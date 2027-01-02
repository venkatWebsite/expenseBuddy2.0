import React, { useEffect, useState } from "react";
import { Capacitor } from "@capacitor/core";
import {
  Activity,
  ChevronDown,
  ChevronUp,
  ClipboardPaste,
  Landmark,
  Loader2,
  MailCheck,
  RefreshCw,
  ShieldCheck,
  Smartphone,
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
  getNativeUpiStatus,
  openAndroidBatterySettings,
  openAndroidNotificationSettings,
  processDetectedUpiEvent,
  syncNativeUpiConfig,
  type NativeUpiStatus,
} from "@/lib/upi-bridge";
import { syncAllUpiTransactions } from "@/lib/upi-sync";
import { cn } from "@/lib/utils";

function formatDiagTime(epochMs?: number): string {
  if (!epochMs) return "";
  try {
    return new Date(epochMs).toLocaleString(undefined, {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return "";
  }
}

export default function UpiSettingsCard() {
  const isNative = Capacitor.isNativePlatform();
  const [settings, setSettings] = useState<UpiSettings>(() => getUpiSettings());
  const [nativeStatus, setNativeStatus] = useState<NativeUpiStatus | null>(null);
  const [showConsent, setShowConsent] = useState(false);
  const [showMoreApps, setShowMoreApps] = useState(false);
  const [showPasteTool, setShowPasteTool] = useState(false);
  const [pasteAppId, setPasteAppId] = useState<AlertSourceId>("google_pay");
  const [pasteText, setPasteText] = useState("");
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);

  const refreshStatus = async () => {
    setIsRefreshing(true);
    try {
      const status = await getNativeUpiStatus();
      setNativeStatus(status);
    } finally {
      setIsRefreshing(false);
    }
  };

  const handleSyncNow = async () => {
    setIsSyncing(true);
    try {
      const res = await syncAllUpiTransactions();
      if (res.nativeStatus) setNativeStatus(res.nativeStatus);

      if (res.emailAttempted && res.emailSummary && !res.emailSummary.ok) {
        toast.error(res.emailSummary.error || "Email sync failed.");
      } else if (res.totalNewPayments > 0) {
        toast.success(
          `Synced ${res.totalNewPayments} new payment${res.totalNewPayments === 1 ? "" : "s"}`,
        );
      } else if (!isNative && !res.emailAttempted) {
        toast.info(
          "Live UPI notification sync runs on the Android app. Connect Gmail SSO or use Quick Parse below.",
        );
      } else if (isNative && res.nativeStatus && !res.nativeStatus.permissionGranted) {
        toast.warning("Grant Notification Access so Expense Buddy can read payment alerts.");
      } else if (isNative && res.nativeStatus && !res.nativeStatus.listenerConnected) {
        toast.info("Reconnecting background listener… pull down or tap Sync again in a few seconds.");
      } else {
        const scannedParts: string[] = [];
        if (isNative) {
          scannedParts.push(`${res.nativeScannedActive} active alert${res.nativeScannedActive === 1 ? "" : "s"}`);
        }
        if (res.emailAttempted && res.emailSummary) {
          scannedParts.push(`${res.emailSummary.scannedInRange} email${res.emailSummary.scannedInRange === 1 ? "" : "s"}`);
        }
        toast.info(
          scannedParts.length > 0
            ? `Up to date — checked ${scannedParts.join(" & ")}, no new payments.`
            : "All caught up — no new UPI payments found.",
        );
      }
    } finally {
      setIsSyncing(false);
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
    const isFirstConsent = !settings.consentAcceptedAt;
    const next: UpiSettings = {
      ...settings,
      enabled: true,
      trackBankEmails: isFirstConsent ? true : settings.trackBankEmails,
      trackBankApps: isFirstConsent ? true : settings.trackBankApps,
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
      toast.success("UPI, bank app & verified bank email tracking is now active");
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
    const label = field === "trackBankEmails" ? "Bank Email Alerts" : "Bank App Alerts";
    if (!isNative) {
      toast.info(
        `Live push ${label} run only on the Android app. Use Email UPI Aggregator above to fetch emails on web.`,
      );
      return;
    }
    const nextVal = !settings[field];
    if (nextVal && (!nativeStatus?.permissionGranted || !settings.consentAcceptedAt)) {
      setShowConsent(true);
      return;
    }
    await persistSettings({ ...settings, [field]: nextVal });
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

        {/* Privacy Assurance Strip & Sync CTA */}
        <div className="space-y-2.5">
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

          <button
            type="button"
            disabled={isSyncing}
            onClick={handleSyncNow}
            className="w-full py-2.5 px-4 rounded-2xl bg-primary/12 hover:bg-primary/18 border border-primary/25 text-primary text-xs font-bold active:scale-[0.98] transition-all flex items-center justify-center gap-2 disabled:opacity-60"
          >
            {isSyncing ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <RefreshCw className="w-3.5 h-3.5" />
            )}
            {isSyncing ? "Syncing UPI transactions..." : "Sync UPI Now"}
          </button>

          {/* Android Live Listener Health */}
          {isNative && (
            <div className="rounded-2xl bg-secondary/35 border border-border/60 p-3 space-y-2">
              <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                <Activity className="w-3 h-3 text-primary" />
                Live Listener Health
              </div>
              <div className="space-y-1.5 text-[11px]">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-muted-foreground">Notification Access</span>
                  <div className="flex items-center gap-2">
                    <span
                      className={cn(
                        "font-bold text-[10px] px-2 py-0.5 rounded-full",
                        nativeStatus?.permissionGranted
                          ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400"
                          : "bg-amber-500/15 text-amber-700 dark:text-amber-300",
                      )}
                    >
                      {nativeStatus?.permissionGranted ? "Granted" : "Missing"}
                    </span>
                    {!nativeStatus?.permissionGranted && (
                      <button
                        type="button"
                        onClick={() => setShowConsent(true)}
                        className="text-[10px] font-bold text-primary hover:underline"
                      >
                        Grant
                      </button>
                    )}
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2">
                  <span className="text-muted-foreground">Background Service</span>
                  <div className="flex items-center gap-2">
                    <span
                      className={cn(
                        "font-bold text-[10px] px-2 py-0.5 rounded-full",
                        nativeStatus?.listenerConnected
                          ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400"
                          : "bg-amber-500/15 text-amber-700 dark:text-amber-300",
                      )}
                    >
                      {nativeStatus?.listenerConnected ? "Connected" : "Disconnected"}
                    </span>
                    {!nativeStatus?.listenerConnected && nativeStatus?.permissionGranted && (
                      <button
                        type="button"
                        disabled={isSyncing}
                        onClick={handleSyncNow}
                        className="text-[10px] font-bold text-primary hover:underline"
                      >
                        Reconnect
                      </button>
                    )}
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2">
                  <span className="text-muted-foreground">Battery Mode</span>
                  <div className="flex items-center gap-2">
                    <span
                      className={cn(
                        "font-bold text-[10px] px-2 py-0.5 rounded-full",
                        nativeStatus?.batteryOptimizationIgnored !== false
                          ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400"
                          : "bg-amber-500/15 text-amber-700 dark:text-amber-300",
                      )}
                    >
                      {nativeStatus?.batteryOptimizationIgnored !== false
                        ? "Unrestricted"
                        : "Optimized"}
                    </span>
                    {nativeStatus?.batteryOptimizationIgnored === false && (
                      <button
                        type="button"
                        onClick={() => openAndroidBatterySettings()}
                        className="text-[10px] font-bold text-primary hover:underline"
                      >
                        Fix
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {(nativeStatus?.lastSeenAt || nativeStatus?.lastAlertAt) && (
                <div className="pt-1.5 border-t border-border/50 flex flex-col gap-0.5 text-[10px] text-muted-foreground">
                  {nativeStatus.lastSeenAt ? (
                    <span>
                      Last seen alert: <strong>{nativeStatus.lastSeenApp || "Payment app"}</strong>{" "}
                      · {formatDiagTime(nativeStatus.lastSeenAt)}
                    </span>
                  ) : null}
                  {nativeStatus.lastAlertAt ? (
                    <span className="text-emerald-600 dark:text-emerald-400 font-medium">
                      Last captured payment: {formatDiagTime(nativeStatus.lastAlertAt)}
                    </span>
                  ) : null}
                </div>
              )}
            </div>
          )}

          <p className="text-[10px] text-muted-foreground leading-relaxed px-1">
            Reads UPI app alerts directly. Bank App &amp; Bank Email Alerts keep ≤ ₹500 payments
            tracked even when bank SMS alerts stop under Jan 2027 RBI rules.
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

        {/* Opt-In Live Push Alerts for ≤ ₹500 (Android) */}
        <div id="upi-live-push-section" className="border-t border-border/60 pt-4 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-bold text-foreground">
              Live Push Alerts for ≤ ₹500 (Android)
            </span>
            <span
              className={cn(
                "text-[9px] font-bold px-2 py-0.5 rounded-full shrink-0",
                !isNative
                  ? "bg-secondary text-muted-foreground"
                  : !nativeStatus?.permissionGranted
                    ? "bg-amber-500/15 text-amber-700 dark:text-amber-300"
                    : nativeStatus?.listenerConnected
                      ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400"
                      : "bg-primary/10 text-primary",
              )}
            >
              {!isNative
                ? "Android App Only"
                : !nativeStatus?.permissionGranted
                  ? "Needs Access"
                  : nativeStatus?.listenerConnected
                    ? "Listening"
                    : "Opt-in"}
            </span>
          </div>

          <div className="space-y-2">
            {(
              [
                {
                  field: "trackBankEmails" as const,
                  title: "Bank Email Alerts",
                  subtitle: "Gmail, Outlook, Samsung, Yahoo · Verified bank alerts only",
                  detected: nativeStatus?.installedEmailApps || [],
                  icon: <MailCheck className="w-4 h-4" />,
                  iconClass: "bg-teal-500/12 text-teal-600 dark:text-teal-400",
                  ariaLabel: "Toggle opt-in Bank Email Alerts for payments under ₹500",
                },
                {
                  field: "trackBankApps" as const,
                  title: "Bank App Alerts",
                  subtitle: "HDFC, ICICI, SBI, Axis, Kotak, IDFC, Canara, BOB & 6 more banks",
                  detected: nativeStatus?.installedBankApps || [],
                  icon: <Landmark className="w-4 h-4" />,
                  iconClass: "bg-blue-500/12 text-blue-600 dark:text-blue-400",
                  ariaLabel: "Toggle opt-in Indian Bank App Alerts",
                },
              ] as const
            ).map((row) => {
              const effectiveOn =
                isNative && Boolean(nativeStatus?.permissionGranted) && settings[row.field];
              const rowBadge = !isNative
                ? { label: "Android App Only", cls: "bg-secondary text-muted-foreground" }
                : !nativeStatus?.permissionGranted
                  ? { label: "Needs Access", cls: "bg-amber-500/15 text-amber-700 dark:text-amber-300" }
                  : effectiveOn
                    ? {
                        label: nativeStatus?.listenerConnected ? "Listening" : "Active",
                        cls: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400",
                      }
                    : { label: "Off", cls: "bg-secondary text-muted-foreground" };

              return (
                <div
                  key={row.field}
                  className="rounded-xl bg-secondary/35 border border-border/50 p-3 flex items-center justify-between gap-3"
                >
                  <div className="flex items-start gap-2.5 min-w-0">
                    <div
                      className={cn(
                        "w-8 h-8 rounded-lg flex items-center justify-center shrink-0 mt-0.5",
                        row.iconClass,
                      )}
                    >
                      {row.icon}
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <p className="text-[11px] font-bold text-foreground leading-tight">
                          {row.title}
                        </p>
                        <span
                          className={cn(
                            "text-[9px] font-bold px-1.5 py-0.5 rounded-full leading-none",
                            rowBadge.cls,
                          )}
                        >
                          {rowBadge.label}
                        </span>
                      </div>
                      <p className="text-[10px] text-muted-foreground leading-snug mt-0.5">
                        {row.subtitle}
                      </p>
                      {isNative && row.detected.length > 0 && (
                        <p className="text-[9px] text-primary font-medium mt-0.5 truncate">
                          Detected: {row.detected.join(", ")}
                        </p>
                      )}
                    </div>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={effectiveOn}
                    aria-disabled={!isNative}
                    aria-label={row.ariaLabel}
                    onClick={() => handleToggleFallback(row.field)}
                    className={cn(
                      "w-10 h-5.5 rounded-full relative transition-colors shrink-0",
                      !isNative && "opacity-50",
                      effectiveOn ? "bg-primary" : "bg-zinc-300 dark:bg-zinc-700",
                    )}
                  >
                    <span
                      className={cn(
                        "absolute top-0.5 w-4.5 h-4.5 bg-white rounded-full transition-all shadow-sm",
                        effectiveOn ? "right-0.5" : "left-0.5",
                      )}
                    />
                  </button>
                </div>
              );
            })}
          </div>
          <p className="text-[10px] text-muted-foreground leading-relaxed px-0.5">
            Auto-deduped across sources (5-minute window for email sync) so UPI app and bank email
            alerts never double-count.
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
