import React, { useEffect, useState } from "react";
import { Capacitor } from "@capacitor/core";
import {
  Activity,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  FlaskConical,
  Landmark,
  Loader2,
  MailCheck,
  MessageSquareText,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import { extractPlainText, isVerifiedPaymentEmailHeader } from "@shared/email-mime";
import UpiLogo from "./upi-logo";
import UpiConsentDialog from "./upi-consent-dialog";
import {
  UPI_APPS,
  diagnoseUpiNotificationText,
  parseEmailAlertText,
  suggestCategoryForUpi,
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
import { cn, formatCurrency } from "@/lib/utils";
import { getCustomCategories, getProfile } from "@/lib/storage";

const DIAG_STATUS_LABELS: Record<string, string> = {
  captured: "Captured payment",
  duplicate: "Duplicate skipped",
  income_skipped: "Income skipped (Expenses Only)",
  no_match: "Ignored (not a payment alert)",
  source_disabled: "Source toggle is off",
  master_off: "UPI Auto-Tracking toggle is OFF",
  sender_unverified: "Sender ID not a verified bank",
  otp_or_promo: "Blocked (OTP / promo / failed alert)",
  no_bank_context: "Missing bank transaction context",
  no_amount: "No payment amount found",
  no_verb: "No debit/credit action found",
};

interface SimulatorSample {
  label: string;
  appId: AlertSourceId;
  senderTitle: string;
  text: string;
  isNegative?: boolean;
}

const SIMULATOR_SAMPLES: SimulatorSample[] = [
  {
    label: "₹100 IDFC SMS",
    appId: "bank_sms_alert",
    senderTitle: "AD-IDFCBK-S",
    text: "Your A/c XX7195 debited by Rs. 100.00 on 02/01/27; VEN-KATARAMANAN P credited. RRN 676233869135. Available balance Rs. 68,171.66. Team IDFC FIRST Bank",
  },
  {
    label: "₹500 SBI SMS (no ₹)",
    appId: "bank_sms_alert",
    senderTitle: "AD-SBIUPI-S",
    text: "Dear UPI user A/C X6299 debited by 500.00 on date 02Jan27 trf to RAHUL SHARMA Refno 700123456789",
  },
  {
    label: "₹500 ICICI SMS",
    appId: "bank_sms_alert",
    senderTitle: "JD-ICICIB-S",
    text: "ICICI Bank Acct XX123 debited for Rs 500.00 on 02-Jan-27; RAHUL SHARMA credited. UPI:700123456789.",
  },
  {
    label: "₹500 HDFC SMS",
    appId: "bank_sms_alert",
    senderTitle: "VK-HDFCBK-S",
    text: "Sent Rs.500.00 From HDFC Bank A/C *1234 To PRIYA VERMA On 02/01/27 Ref 700123456789 Not You? Call 18002586161/SMS BLOCK UPI to 7308080808",
  },
  {
    label: "₹40 GPay Chai",
    appId: "google_pay",
    senderTitle: "Google Pay",
    text: "Paid ₹40 to Chai Point",
  },
  {
    label: "Blocked Personal SMS",
    appId: "bank_sms_alert",
    senderTitle: "+91 98765 43210",
    text: "Sent Rs.500.00 from HDFC Bank A/C *1234 to Rahul",
    isNegative: true,
  },
  {
    label: "Blocked OTP",
    appId: "bank_sms_alert",
    senderTitle: "AD-HDFCBK-S",
    text: "Your OTP for Rs.500.00 UPI txn is 654321. Do not share.",
    isNegative: true,
  },
];

interface LiveSimResult {
  ok: boolean;
  reason: string;
  outcome?: "saved" | "queued" | "skipped" | "skipped_income";
  amount?: number;
  type?: "expense" | "income";
  merchant?: string;
  category?: string;
  upiAppLabel?: string;
}

interface EmailSimSummary {
  scanned: number;
  verifiedBank: number;
  saved: number;
  queued: number;
  duplicates: number;
  personalDropped: number;
  details: Array<{ label: string; status: "saved" | "queued" | "duplicate" | "dropped"; note: string }>;
}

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
  const [showPasteTool, setShowPasteTool] = useState(!isNative);
  const [testerTab, setTesterTab] = useState<"notification" | "email">("notification");
  const [pasteAppId, setPasteAppId] = useState<AlertSourceId>("bank_sms_alert");
  const [pasteSenderTitle, setPasteSenderTitle] = useState("AD-SBIUPI-S");
  const [pasteText, setPasteText] = useState("");
  const [liveSimResult, setLiveSimResult] = useState<LiveSimResult | null>(null);
  const [emailSimSummary, setEmailSimSummary] = useState<EmailSimSummary | null>(null);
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
      autoSave: isFirstConsent ? true : settings.autoSave,
      trackBankSms: true,
      trackBankEmails: true,
      trackBankApps: true,
      settingsVersion: 2,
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
      toast.success("Live UPI, verified Bank SMS, bank app & bank email tracking is now active");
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

  const handleToggleFallback = async (
    field: "trackBankSms" | "trackBankEmails" | "trackBankApps",
  ) => {
    const label =
      field === "trackBankSms"
        ? "Bank SMS Alerts"
        : field === "trackBankEmails"
          ? "Bank Email Alerts"
          : "Bank App Alerts";
    if (!isNative) {
      toast.info(
        `Live push ${label} run only on the Android app. Use the Local Live Tester below to test on web.`,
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

  const handleSelectSample = (sample: SimulatorSample) => {
    setPasteAppId(sample.appId);
    setPasteSenderTitle(sample.senderTitle);
    setPasteText(sample.text);
    setLiveSimResult(null);
  };

  const handleQuickParse = () => {
    const raw = pasteText.trim();
    if (!raw) return;

    const diag = diagnoseUpiNotificationText({
      appId: pasteAppId,
      title: pasteSenderTitle.trim() || undefined,
      text: raw,
    });

    if (!diag.parsed) {
      setLiveSimResult({
        ok: false,
        reason: diag.reason,
      });
      toast.error(diag.reason);
      return;
    }

    const parsed = diag.parsed;
    const suggestion = suggestCategoryForUpi(
      parsed.merchant,
      parsed.type,
      parsed.partyType,
      getCustomCategories(),
    );
    const outcome = processDetectedUpiEvent(parsed, { sourceMode: "live" });
    setLiveSimResult({
      ok: outcome === "saved" || outcome === "queued",
      reason:
        outcome === "saved"
          ? `Auto-saved live to Home Balance & History`
          : outcome === "queued"
            ? `Queued in Review Inbox on Home`
            : outcome === "skipped_income"
              ? `Skipped — Income tracking is turned off (Expenses Only)`
              : `Skipped — Duplicate already recorded in window`,
      outcome,
      amount: parsed.amount,
      type: parsed.type,
      merchant: parsed.merchant,
      category: suggestion.category,
      upiAppLabel: parsed.upiAppLabel,
    });

    if (outcome === "skipped" || outcome === "skipped_income") {
      toast.info(
        outcome === "skipped_income"
          ? "Skipped — Income tracking is turned off (Expenses Only mode)."
          : "Duplicate payment ignored.",
      );
    }
  };

  const handleRunEmailSim = () => {
    const now = Date.now();
    const hdfcHtmlRawMime = [
      "From: HDFC Bank InstaAlerts <alerts@hdfcbank.net>",
      'Content-Type: multipart/alternative; boundary="SIM_BOUND"',
      "",
      "--SIM_BOUND",
      "Content-Type: text/plain; charset=UTF-8",
      "",
      "Please view this email in an HTML compatible email client.",
      "--SIM_BOUND",
      "Content-Type: text/html; charset=UTF-8",
      "",
      "<div>Rs.100.00 has been debited from account **1234 to VPA chai@okicici CHAI POINT on 02-01-27. Ref 700123456100.</div>",
      "--SIM_BOUND--",
      "",
    ].join("\r\n");

    const sampleEmails = [
      {
        label: "HDFC HTML-only ₹100 (Chai Point)",
        from: "HDFC Bank InstaAlerts <alerts@hdfcbank.net>",
        subject: "View: Account update for your HDFC Bank A/c",
        body: extractPlainText(hdfcHtmlRawMime),
        ts: now - 30_000,
      },
      {
        label: "ICICI P2P ₹200 (Amit Patel)",
        from: "ICICI Bank <alerts@icicibank.com>",
        subject: "Transaction alert for your ICICI Bank Account",
        body: "ICICI Bank Acct XX123 debited for Rs 200.00 on 02-Jan-27; AMIT PATEL credited. UPI:700123456200.",
        ts: now - 20_000,
      },
      {
        label: "HDFC Dup ₹500 (PRIYA VERMA)",
        from: "HDFC Bank InstaAlerts <alerts@hdfcbank.net>",
        subject: "Account update for your HDFC Bank A/c",
        body: "Rs.500.00 has been debited from account **1234 to VPA priya@okaxis PRIYA VERMA on 02-01-27. Ref 700123456789.",
        ts: now - 10_000,
      },
      {
        label: "Personal Gmail (amit@gmail.com ₹300)",
        from: "Amit Patel <amit@gmail.com>",
        subject: "HDFC Bank paid ₹300",
        body: "Hey I paid ₹300 for lunch today!",
        ts: now - 5_000,
      },
    ];

    let verifiedBank = 0;
    let saved = 0;
    let queued = 0;
    let duplicates = 0;
    let personalDropped = 0;
    const details: EmailSimSummary["details"] = [];

    for (const mail of sampleEmails) {
      if (!isVerifiedPaymentEmailHeader(mail.from, mail.subject)) {
        personalDropped += 1;
        details.push({
          label: mail.label,
          status: "dropped",
          note: "Blocked by header-first filter (personal sender)",
        });
        continue;
      }
      const parsed = parseEmailAlertText({
        from: mail.from,
        subject: mail.subject,
        body: mail.body,
        timestamp: mail.ts,
      });
      if (!parsed) {
        details.push({
          label: mail.label,
          status: "dropped",
          note: "No valid completed payment found",
        });
        continue;
      }
      verifiedBank += 1;
      const outcome = processDetectedUpiEvent(parsed, { sourceMode: "batch" });
      if (outcome === "saved") {
        saved += 1;
        details.push({
          label: mail.label,
          status: "saved",
          note: `Auto-saved ${parsed.merchant} (${parsed.upiAppLabel})`,
        });
      } else if (outcome === "queued") {
        queued += 1;
        details.push({
          label: mail.label,
          status: "queued",
          note: `Queued in Review Inbox (${parsed.merchant})`,
        });
      } else {
        duplicates += 1;
        details.push({
          label: mail.label,
          status: "duplicate",
          note:
            outcome === "skipped_income"
              ? "Income skipped (Expenses Only)"
              : "Deduped against existing SMS/Email transaction",
        });
      }
    }

    setEmailSimSummary({
      scanned: sampleEmails.length,
      verifiedBank,
      saved,
      queued,
      duplicates,
      personalDropped,
      details,
    });

    if (saved + queued > 0) {
      toast.success(
        `Email sync simulated: ${saved + queued} new imported, ${duplicates} deduped, ${personalDropped} personal dropped.`,
      );
    } else {
      toast.info(
        `Email sync simulated: all ${duplicates} bank alerts already imported, ${personalDropped} personal dropped.`,
      );
    }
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
              <span className="truncate">Zero READ_SMS · No OTPs · On-Device</span>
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

          {/* Auto-Sync Every 12 Hours Toggle */}
          <div className="rounded-2xl bg-secondary/40 border border-border/60 px-3.5 py-2.5 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-xs font-bold text-foreground leading-tight">
                Auto-Sync Every 12 Hours
              </p>
              <p className="text-[10px] text-muted-foreground mt-0.5 leading-snug">
                {(() => {
                  const lastTs = Math.max(
                    settings.lastAutoSyncAt || 0,
                    nativeStatus?.lastAutoSyncAt || 0,
                  );
                  if (!settings.autoSync12h) return "Paused — manual Sync UPI only";
                  if (!lastTs) return "Checks live alerts & linked Gmail automatically";
                  const nextTs = lastTs + 12 * 60 * 60 * 1000;
                  const diffMs = nextTs - Date.now();
                  const nextLabel =
                    diffMs <= 0
                      ? "due now"
                      : `next in ${Math.max(1, Math.ceil(diffMs / 3_600_000))}h`;
                  return `Last: ${formatDiagTime(lastTs)} · ${nextLabel}`;
                })()}
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={settings.autoSync12h}
              aria-label="Toggle auto-sync UPI transactions every 12 hours"
              onClick={async () => {
                const nextVal = !settings.autoSync12h;
                await persistSettings({ ...settings, autoSync12h: nextVal });
                toast.info(
                  nextVal ? "Auto-sync every 12 hours enabled" : "12-hour auto-sync paused",
                );
              }}
              className={cn(
                "w-11 h-6 rounded-full relative transition-colors shrink-0",
                settings.autoSync12h ? "bg-primary" : "bg-zinc-300 dark:bg-zinc-700",
              )}
            >
              <span
                className={cn(
                  "absolute top-1 w-4 h-4 bg-white rounded-full transition-all shadow-sm",
                  settings.autoSync12h ? "right-1" : "left-1",
                )}
              />
            </button>
          </div>

          {/* Android Live Listener Health */}
          {isNative && (
            <div className="rounded-2xl bg-secondary/35 border border-border/60 p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                  <Activity className="w-3 h-3 text-primary" />
                  Live Listener Health
                </div>
                {nativeStatus?.appVersionName ? (
                  <span className="text-[10px] font-mono font-semibold px-2 py-0.5 rounded-full bg-background/70 border border-border/60 text-muted-foreground">
                    v{nativeStatus.appVersionName}
                    {nativeStatus.appVersionCode ? ` (${nativeStatus.appVersionCode})` : ""}
                  </span>
                ) : null}
              </div>
              {nativeStatus?.permissionGranted && !settings.enabled && (
                <div className="rounded-xl bg-amber-500/12 border border-amber-500/30 px-2.5 py-2 text-[10.5px] font-semibold text-amber-800 dark:text-amber-200 leading-snug">
                  Notification Access is granted, but UPI Auto-Tracking above is OFF.
                </div>
              )}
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

              {(nativeStatus?.lastSeenAt ||
                nativeStatus?.lastAlertAt ||
                nativeStatus?.lastDiagAt) && (
                <div className="pt-1.5 border-t border-border/50 flex flex-col gap-0.5 text-[10px] text-muted-foreground">
                  {nativeStatus.lastSeenAt ? (
                    <span>
                      Last seen alert: <strong>{nativeStatus.lastSeenApp || "Payment app"}</strong>{" "}
                      · {formatDiagTime(nativeStatus.lastSeenAt)}
                    </span>
                  ) : null}
                  {nativeStatus.lastDiagStatus && nativeStatus.lastDiagAt ? (
                    <span>
                      Last check:{" "}
                      <strong>
                        {DIAG_STATUS_LABELS[nativeStatus.lastDiagStatus] ||
                          nativeStatus.lastDiagStatus}
                      </strong>
                      {nativeStatus.lastDiagSource ? ` (${nativeStatus.lastDiagSource})` : ""} ·{" "}
                      {formatDiagTime(nativeStatus.lastDiagAt)}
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
            Reads UPI apps &amp; verified DLT Bank SMS notifications live (zero{" "}
            <code className="font-mono">READ_SMS</code>). Sync UPI also fetches silent ₹100–₹500
            payments via Gmail SSO when SMS or email notifications are off.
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

        {/* Opt-In Live Push Alerts (Android) */}
        <div id="upi-live-push-section" className="border-t border-border/60 pt-4 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-bold text-foreground">
              Live Push Alerts (Android)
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
                  field: "trackBankSms" as const,
                  title: "Bank SMS Alerts (Notification Access)",
                  recommended: true,
                  subtitle:
                    "Google/Samsung Messages · Verified DLT bank senders only · Zero READ_SMS · Drops personal texts & OTPs",
                  detected: nativeStatus?.installedSmsApps || [],
                  icon: <MessageSquareText className="w-4 h-4" />,
                  iconClass: "bg-indigo-500/12 text-indigo-600 dark:text-indigo-400",
                  ariaLabel: "Toggle opt-in Bank SMS Notification Alerts via Notification Access",
                },
                {
                  field: "trackBankEmails" as const,
                  title: "Bank Email Alerts",
                  recommended: false,
                  subtitle: "Gmail, Outlook, Samsung, Yahoo · Verified bank alerts only",
                  detected: nativeStatus?.installedEmailApps || [],
                  icon: <MailCheck className="w-4 h-4" />,
                  iconClass: "bg-teal-500/12 text-teal-600 dark:text-teal-400",
                  ariaLabel: "Toggle opt-in Bank Email Alerts for payments under ₹500",
                },
                {
                  field: "trackBankApps" as const,
                  title: "Bank App Alerts",
                  recommended: false,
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
                        {row.recommended && (
                          <span className="text-[8px] font-bold uppercase tracking-wide px-1.5 py-0.5 rounded-full bg-primary/15 text-primary leading-none">
                            Recommended
                          </span>
                        )}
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
            Auto-deduped across sources (2-min live, 10-min email sync window) so UPI app, Bank
            SMS, and bank email alerts never double-count.
          </p>
        </div>

        {/* Local Live Transaction & Email Sync Tester (works on Web & Android) */}
        <div id="local-live-tester" className="border-t border-border/60 pt-4">
          <button
            type="button"
            onClick={() => setShowPasteTool((prev) => !prev)}
            aria-expanded={showPasteTool}
            className="w-full flex items-center justify-between text-xs font-bold text-foreground"
          >
            <span className="flex items-center gap-1.5">
              <FlaskConical className="w-3.5 h-3.5 text-primary" />
              Local Live Transaction &amp; Email Sync Tester
            </span>
            {showPasteTool ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
          </button>

          {showPasteTool && (
            <div className="mt-3 space-y-3">
              {/* Two-tab switcher */}
              <div className="grid grid-cols-2 gap-1.5 bg-secondary/50 p-1 rounded-xl border border-border/50">
                <button
                  type="button"
                  onClick={() => setTesterTab("notification")}
                  className={cn(
                    "py-2 px-2 rounded-lg text-[10px] font-bold transition-all",
                    testerTab === "notification"
                      ? "bg-card text-foreground shadow-sm"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  Live Notification Simulator
                </button>
                <button
                  type="button"
                  onClick={() => setTesterTab("email")}
                  className={cn(
                    "py-2 px-2 rounded-lg text-[10px] font-bold transition-all",
                    testerTab === "email"
                      ? "bg-card text-foreground shadow-sm"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  Sync ≤ ₹500 Email Simulator
                </button>
              </div>

              {testerTab === "notification" ? (
                <div className="space-y-2.5">
                  <div className="flex flex-wrap gap-1.5">
                    {SIMULATOR_SAMPLES.map((sample) => (
                      <button
                        key={sample.label}
                        type="button"
                        onClick={() => handleSelectSample(sample)}
                        className={cn(
                          "px-2.5 py-1 rounded-full text-[10px] font-semibold border transition-colors",
                          sample.isNegative
                            ? "bg-rose-500/8 border-rose-500/25 text-rose-600 dark:text-rose-400 hover:bg-rose-500/15"
                            : "bg-secondary/60 border-border/60 text-foreground hover:bg-accent",
                        )}
                      >
                        {sample.label}
                      </button>
                    ))}
                  </div>

                  <div className="flex items-center gap-2">
                    <UpiLogo appId={pasteAppId} size={28} />
                    <select
                      aria-label="Select alert source for simulated notification"
                      value={pasteAppId}
                      onChange={(e) => {
                        const next = e.target.value as AlertSourceId;
                        setPasteAppId(next);
                        if (next === "bank_sms_alert" && !pasteSenderTitle) {
                          setPasteSenderTitle("AD-SBIUPI-S");
                        }
                        setLiveSimResult(null);
                      }}
                      className="flex-1 bg-secondary/45 border border-border/60 rounded-xl px-3 py-2 text-xs font-semibold outline-none"
                    >
                      <option value="bank_sms_alert">Bank SMS Alert (DLT Verified)</option>
                      <option value="bank_email">Bank Email Alert (≤ ₹500 RBI)</option>
                      <option value="bank_app">Bank App Alert</option>
                      {UPI_APPS.map((app) => (
                        <option key={app.id} value={app.id}>
                          {app.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <input
                    type="text"
                    aria-label="Simulated sender or notification title"
                    value={pasteSenderTitle}
                    onChange={(e) => {
                      setPasteSenderTitle(e.target.value);
                      setLiveSimResult(null);
                    }}
                    placeholder="Sender ID / Title (e.g. AD-SBIUPI-S, VK-HDFCBK-S, Google Pay)"
                    className="w-full bg-secondary/35 border border-border/60 rounded-xl px-3 py-2 text-xs outline-none focus:border-primary/40"
                  />

                  <textarea
                    rows={2}
                    aria-label="Simulated alert text"
                    value={pasteText}
                    onChange={(e) => {
                      setPasteText(e.target.value);
                      setLiveSimResult(null);
                    }}
                    placeholder={
                      pasteAppId === "bank_sms_alert"
                        ? 'e.g. "Dear UPI user A/C X6299 debited by 500.00 on date 02Jan27 trf to RAHUL SHARMA Refno 700123456789"'
                        : pasteAppId === "bank_email"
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
                    Simulate Live Notification
                  </button>

                  {liveSimResult && (
                    <div
                      role="status"
                      className={cn(
                        "rounded-xl border p-3 text-[11px] leading-relaxed flex items-start gap-2",
                        liveSimResult.ok
                          ? "bg-emerald-500/10 border-emerald-500/25 text-emerald-800 dark:text-emerald-200"
                          : liveSimResult.outcome === "skipped" ||
                              liveSimResult.outcome === "skipped_income"
                            ? "bg-amber-500/10 border-amber-500/25 text-amber-800 dark:text-amber-200"
                            : "bg-rose-500/10 border-rose-500/25 text-rose-700 dark:text-rose-300",
                      )}
                    >
                      {liveSimResult.ok ? (
                        <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-500" />
                      ) : (
                        <XCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-500" />
                      )}
                      <div className="space-y-0.5 min-w-0">
                        <p className="font-bold">{liveSimResult.reason}</p>
                        {liveSimResult.merchant && typeof liveSimResult.amount === "number" && (
                          <p className="text-[10px] opacity-90">
                            {liveSimResult.type === "income" ? "+" : "-"}
                            {formatCurrency(
                              liveSimResult.amount,
                              getProfile()?.currency || "₹",
                            )}{" "}
                            · <strong>{liveSimResult.merchant}</strong> ·{" "}
                            {liveSimResult.category} · {liveSimResult.upiAppLabel}
                          </p>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <div className="space-y-2.5">
                  <p className="text-[10px] text-muted-foreground leading-relaxed">
                    Simulates tapping <strong>Sync UPI</strong> when SMS &amp; email push
                    notifications are disabled on your phone: tests HTML-only HDFC (₹100 Chai
                    Point), ICICI P2P (₹200 Amit Patel), a duplicate ₹500 HDFC email (deduped
                    against live SMS), and a blocked personal Gmail (<code>amit@gmail.com</code>).
                  </p>

                  <button
                    type="button"
                    onClick={handleRunEmailSim}
                    className="w-full py-2.5 rounded-xl bg-primary text-primary-foreground text-xs font-bold active:scale-[0.98] transition-all flex items-center justify-center gap-2"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    Run Simulated Email Sync Batch
                  </button>

                  {emailSimSummary && (
                    <div
                      role="status"
                      className="rounded-xl bg-secondary/45 border border-border/60 p-3 space-y-2 text-[10px]"
                    >
                      <p className="font-bold text-foreground">
                        Scanned {emailSimSummary.scanned} · Verified Bank:{" "}
                        {emailSimSummary.verifiedBank} · Saved: {emailSimSummary.saved} · Queued:{" "}
                        {emailSimSummary.queued} · Deduped: {emailSimSummary.duplicates} · Personal
                        Dropped: {emailSimSummary.personalDropped}
                      </p>
                      <ul className="space-y-1">
                        {emailSimSummary.details.map((item) => (
                          <li
                            key={item.label}
                            className="flex items-start justify-between gap-2 border-t border-border/40 pt-1"
                          >
                            <div className="min-w-0">
                              <p className="font-semibold text-foreground truncate">{item.label}</p>
                              <p className="text-muted-foreground leading-snug">{item.note}</p>
                            </div>
                            <span
                              className={cn(
                                "text-[9px] font-bold px-1.5 py-0.5 rounded-full uppercase shrink-0",
                                item.status === "saved" || item.status === "queued"
                                  ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400"
                                  : item.status === "duplicate"
                                    ? "bg-amber-500/15 text-amber-700 dark:text-amber-300"
                                    : "bg-rose-500/15 text-rose-700 dark:text-rose-400",
                              )}
                            >
                              {item.status}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              )}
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
