import { Capacitor, registerPlugin, type PluginListenerHandle } from "@capacitor/core";
import { App as CapApp } from "@capacitor/app";
import { toast } from "sonner";
import {
  getCustomCategories,
  getProfile,
  getTransactions,
  saveTransaction,
} from "./storage";
import {
  UPI_APP_BY_ID,
  suggestCategoryForUpi,
  type AlertSourceId,
  type AlertSourceKind,
  type ParsedUpiEvent,
  type UpiAppId,
} from "./upi-parser";
import {
  computeUpiExpenseSpend,
  enqueuePendingUpiDraft,
  getUpiSettings,
  hasCrossSourceDuplicate,
  type UpiSettings,
} from "./upi-storage";
import { formatCurrency, generateId } from "./utils";

export interface NativeEmailLinkStatus {
  linked: boolean;
  verified: boolean;
  email?: string;
  provider?: string;
  authMode?: "gmail_sso" | "imap";
  host?: string;
  port?: number;
  verifiedAt?: number;
  lastSyncAt?: number;
  lastSyncCount?: number;
  lastError?: string;
  totalMessages?: number;
}

export interface NativeUpiStatus {
  supported: boolean;
  permissionGranted: boolean;
  listenerConnected: boolean;
  batteryOptimizationIgnored?: boolean;
  enabled: boolean;
  trackIncome: boolean;
  trackBankSms: boolean;
  trackBankApps: boolean;
  trackBankEmails: boolean;
  pendingCount: number;
  lastAlertAt?: number;
  lastSeenAt?: number;
  lastSeenApp?: string;
  lastDiagStatus?: string;
  lastDiagSource?: string;
  lastDiagAt?: number;
  signingSha1?: string;
  appVersionName?: string;
  appVersionCode?: number;
  autoSync12h?: boolean;
  lastAutoSyncAt?: number;
  enabledPackages: string[];
  installedEmailApps: string[];
  installedBankApps: string[];
  installedSmsApps: string[];
  emailLink?: NativeEmailLinkStatus;
}

export interface RawNativeUpiEvent {
  amount: number;
  type: "expense" | "income";
  merchant: string;
  partyType?: "merchant" | "person";
  upiAppId: string;
  upiAppLabel: string;
  upiPackage: string;
  sourceKind?: AlertSourceKind;
  timestamp: number;
  fingerprint: string;
  crossSourceKey?: string;
}

interface UpiTrackerNativePlugin {
  getStatus(): Promise<NativeUpiStatus>;
  openNotificationAccessSettings(): Promise<{ opened: boolean }>;
  openBatteryOptimizationSettings(): Promise<{ opened: boolean }>;
  syncNow(): Promise<{
    ok: boolean;
    scannedActiveCount?: number;
    items: RawNativeUpiEvent[];
    status?: NativeUpiStatus;
  }>;
  setConfig(options: {
    enabled?: boolean;
    trackIncome?: boolean;
    trackBankSms?: boolean;
    trackBankApps?: boolean;
    trackBankEmails?: boolean;
    autoSync12h?: boolean;
    enabledPackages?: string[];
  }): Promise<NativeUpiStatus>;
  drainPendingTransactions(): Promise<{ items: RawNativeUpiEvent[] }>;
  clearAllUpiData(): Promise<{ ok: boolean }>;
  pickGoogleAccount(): Promise<{
    ok: boolean;
    cancelled?: boolean;
    email?: string;
    displayName?: string;
    error?: string;
  }>;
  connectGmailSso(): Promise<{
    ok: boolean;
    cancelled?: boolean;
    totalMessages?: number;
    error?: string;
    errorCode?: string;
    signingSha1?: string;
    status?: NativeEmailLinkStatus;
  }>;
  getEmailLinkStatus(): Promise<NativeEmailLinkStatus>;
  linkEmailAccount(options: {
    email: string;
    host: string;
    port: number;
    provider: string;
    password: string;
  }): Promise<{
    ok: boolean;
    totalMessages?: number;
    error?: string;
    status?: NativeEmailLinkStatus;
  }>;
  verifyEmailConnection(): Promise<{
    ok: boolean;
    totalMessages?: number;
    error?: string;
    status?: NativeEmailLinkStatus;
  }>;
  unlinkEmailAccount(): Promise<{ ok: boolean; status?: NativeEmailLinkStatus }>;
  fetchEmailTransactions(options: {
    fromStartMs: number;
    toEndMs: number;
  }): Promise<{
    ok: boolean;
    scannedInRange?: number;
    verifiedBankCount?: number;
    matchedAlerts?: number;
    items?: RawNativeUpiEvent[];
    error?: string;
    status?: NativeEmailLinkStatus;
  }>;
  addListener(
    eventName: "upiTransactionDetected",
    listenerFunc: (event: RawNativeUpiEvent) => void,
  ): Promise<PluginListenerHandle>;
}

const UpiTracker = registerPlugin<UpiTrackerNativePlugin>("UpiTracker");

function checkAndNotifyUpiSpendLimit(addedAmount: number) {
  const profile = getProfile();
  if (!profile?.upiSpendLimit || profile.notificationsEnabled === false) return;

  const period = profile.upiSpendLimitPeriod || "monthly";
  const spent = computeUpiExpenseSpend(getTransactions(), period);
  const previousSpent = spent - addedAmount;
  const limit = profile.upiSpendLimit;
  const currency = profile.currency || "₹";
  const periodLabel = period === "weekly" ? "weekly" : "monthly";

  if (spent > limit && previousSpent <= limit) {
    toast.warning(
      `UPI limit exceeded! ${formatCurrency(spent, currency)} of your ${formatCurrency(limit, currency)} ${periodLabel} UPI limit used.`,
    );
  } else if (spent >= limit * 0.8 && previousSpent < limit * 0.8) {
    toast.warning(
      `Heads up: ${Math.round((spent / limit) * 100)}% of your ${periodLabel} UPI limit reached.`,
    );
  }
}

export async function getNativeUpiStatus(): Promise<NativeUpiStatus> {
  if (!Capacitor.isNativePlatform()) {
    const local = getUpiSettings();
    return {
      supported: false,
      permissionGranted: false,
      listenerConnected: false,
      enabled: local.enabled,
      trackIncome: local.trackIncome,
      trackBankSms: local.trackBankSms,
      trackBankApps: local.trackBankApps,
      trackBankEmails: local.trackBankEmails,
      pendingCount: 0,
      enabledPackages: [],
      installedEmailApps: [],
      installedBankApps: [],
      installedSmsApps: [],
    };
  }

  try {
    return await UpiTracker.getStatus();
  } catch {
    return {
      supported: false,
      permissionGranted: false,
      listenerConnected: false,
      enabled: false,
      trackIncome: true,
      trackBankSms: false,
      trackBankApps: false,
      trackBankEmails: false,
      pendingCount: 0,
      enabledPackages: [],
      installedEmailApps: [],
      installedBankApps: [],
      installedSmsApps: [],
    };
  }
}

export async function openAndroidNotificationSettings(): Promise<boolean> {
  if (!Capacitor.isNativePlatform()) return false;
  try {
    const res = await UpiTracker.openNotificationAccessSettings();
    return Boolean(res?.opened);
  } catch {
    return false;
  }
}

export async function openAndroidBatterySettings(): Promise<boolean> {
  if (!Capacitor.isNativePlatform()) return false;
  try {
    const res = await UpiTracker.openBatteryOptimizationSettings();
    return Boolean(res?.opened);
  } catch {
    return false;
  }
}

export async function syncNativeUpiConfig(settings: UpiSettings): Promise<NativeUpiStatus | null> {
  if (!Capacitor.isNativePlatform()) return null;
  const enabledPackages = settings.enabledAppIds
    .map((id) => UPI_APP_BY_ID[id]?.packageName)
    .filter((pkg): pkg is string => Boolean(pkg));

  try {
    return await UpiTracker.setConfig({
      enabled: settings.enabled,
      trackIncome: settings.trackIncome,
      trackBankSms: settings.trackBankSms,
      trackBankApps: settings.trackBankApps,
      trackBankEmails: settings.trackBankEmails,
      autoSync12h: settings.autoSync12h,
      enabledPackages,
    });
  } catch {
    return null;
  }
}

export async function clearNativeUpiData(): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  try {
    await UpiTracker.clearAllUpiData();
  } catch {
    // ignore if unavailable
  }
}

// ---- Native Google Account Picker ----

export async function pickNativeGoogleAccount(): Promise<{
  ok: boolean;
  cancelled?: boolean;
  email?: string;
  displayName?: string;
  error?: string;
}> {
  if (!Capacitor.isNativePlatform()) {
    return { ok: false, error: "Native Google Account picker is only available on Android." };
  }
  try {
    return await UpiTracker.pickGoogleAccount();
  } catch {
    return { ok: false, error: "Could not open Google Account picker on this device." };
  }
}

// ---- Passwordless Native Google Gmail SSO ----

export async function connectNativeGmailSso(): Promise<{
  ok: boolean;
  cancelled?: boolean;
  totalMessages?: number;
  error?: string;
  errorCode?: string;
  status?: NativeEmailLinkStatus;
}> {
  if (!Capacitor.isNativePlatform()) {
    return {
      ok: false,
      error: "Passwordless Google Gmail SSO runs natively on the Android app.",
    };
  }
  try {
    return await UpiTracker.connectGmailSso();
  } catch {
    return { ok: false, error: "Could not start Google Gmail authorization on this device." };
  }
}

// ---- Native Email Sync (SSO primary, legacy IMAP compatible) ----

export async function getNativeEmailLinkStatus(): Promise<NativeEmailLinkStatus> {
  if (!Capacitor.isNativePlatform()) return { linked: false, verified: false };
  try {
    return await UpiTracker.getEmailLinkStatus();
  } catch {
    return { linked: false, verified: false };
  }
}

export async function linkNativeEmailAccount(options: {
  email: string;
  host: string;
  port: number;
  provider: string;
  password: string;
}) {
  return UpiTracker.linkEmailAccount(options);
}

export async function verifyNativeEmailConnection() {
  return UpiTracker.verifyEmailConnection();
}

export async function unlinkNativeEmailAccount() {
  return UpiTracker.unlinkEmailAccount();
}

export async function fetchNativeEmailTransactions(options: {
  fromStartMs: number;
  toEndMs: number;
}) {
  return UpiTracker.fetchEmailTransactions(options);
}

export function processDetectedUpiEvent(
  event: ParsedUpiEvent | RawNativeUpiEvent,
  options?: { sourceMode?: "live" | "paste" | "batch" },
): "saved" | "queued" | "skipped" | "skipped_income" {
  const settings = getUpiSettings();
  if (event.type === "income" && !settings.trackIncome) {
    return options?.sourceMode === "batch" ? "skipped_income" : "skipped";
  }

  const appId = event.upiAppId as AlertSourceId;
  const appLabel =
    event.upiAppLabel ||
    (appId === "bank_email"
      ? "Bank Email"
      : appId === "bank_sms_alert"
        ? "Bank SMS"
        : appId === "bank_app"
          ? "Bank App"
          : UPI_APP_BY_ID[appId as UpiAppId]?.label || "UPI");
  const sourceKind: AlertSourceKind =
    event.sourceKind ||
    (appId === "bank_email"
      ? "bank_email"
      : appId === "bank_sms_alert"
        ? "bank_sms_alert"
        : appId === "bank_app"
          ? "bank_app"
          : "upi_app");
  const partyType = event.partyType === "merchant" ? "merchant" : "person";
  const suggestion = suggestCategoryForUpi(
    event.merchant,
    event.type,
    partyType,
    getCustomCategories(),
  );
  const ts = event.timestamp || Date.now();
  const isoDate = new Date(ts).toISOString();
  const crossSourceKey = event.crossSourceKey || `${event.type}|${event.amount.toFixed(2)}`;
  const profile = getProfile();
  const currency = profile?.currency || "₹";

  if (
    hasCrossSourceDuplicate({
      type: event.type,
      amount: event.amount,
      upiAppId: appId,
      sourceKind,
      timestamp: ts,
      crossSourceKey,
    })
  ) {
    return "skipped";
  }

  if (settings.autoSave) {
    const inserted = saveTransaction({
      id: generateId(),
      amount: event.amount,
      type: event.type,
      category: suggestion.category,
      icon: suggestion.icon,
      color: suggestion.color,
      note: event.merchant,
      date: isoDate,
      source: "upi",
      upiApp: appLabel,
      upiAppId: appId,
      partyType,
      upiFingerprint: event.fingerprint,
    });
    if (!inserted) return "skipped";
    if (event.type === "expense" && options?.sourceMode !== "batch") {
      checkAndNotifyUpiSpendLimit(event.amount);
    }
    if (options?.sourceMode === "live") {
      toast.success(`Payment auto-saved: ${formatCurrency(event.amount, currency)} (${event.merchant})`);
    }
    return "saved";
  }

  const { added } = enqueuePendingUpiDraft({
    amount: event.amount,
    type: event.type,
    merchant: event.merchant,
    partyType,
    category: suggestion.category,
    icon: suggestion.icon,
    color: suggestion.color,
    upiAppId: appId,
    upiApp: appLabel,
    sourceKind,
    date: isoDate,
    fingerprint: event.fingerprint,
    crossSourceKey,
  });

  if (!added) return "skipped";
  if (options?.sourceMode === "live") {
    toast.info(`New payment detected: ${formatCurrency(event.amount, currency)} from ${appLabel}`);
  }
  return "queued";
}

export async function syncNativeUpiNow(): Promise<{
  scannedActiveCount: number;
  importedCount: number;
  status: NativeUpiStatus | null;
}> {
  if (!Capacitor.isNativePlatform()) {
    return { scannedActiveCount: 0, importedCount: 0, status: null };
  }
  try {
    const res = await UpiTracker.syncNow();
    const items = Array.isArray(res?.items) ? res.items : [];
    let importedCount = 0;
    for (const item of items) {
      const outcome = processDetectedUpiEvent(item, { sourceMode: "live" });
      if (outcome !== "skipped" && outcome !== "skipped_income") importedCount += 1;
    }
    return {
      scannedActiveCount: Number(res?.scannedActiveCount) || 0,
      importedCount,
      status: res?.status || null,
    };
  } catch {
    return { scannedActiveCount: 0, importedCount: 0, status: null };
  }
}

export async function drainNativeUpiQueue(): Promise<number> {
  if (!Capacitor.isNativePlatform()) return 0;
  try {
    const res = await UpiTracker.drainPendingTransactions();
    const items = Array.isArray(res?.items) ? res.items : [];
    let processed = 0;
    for (const item of items) {
      const outcome = processDetectedUpiEvent(item, { sourceMode: "live" });
      if (outcome !== "skipped" && outcome !== "skipped_income") processed += 1;
    }
    return processed;
  } catch {
    return 0;
  }
}

export function startNativeUpiListeners(): () => void {
  if (!Capacitor.isNativePlatform()) return () => {};

  syncNativeUpiConfig(getUpiSettings()).then(() => {
    syncNativeUpiNow();
  });

  const txListener = UpiTracker.addListener("upiTransactionDetected", (event) => {
    processDetectedUpiEvent(event, { sourceMode: "live" });
  });

  const stateListener = CapApp.addListener("appStateChange", ({ isActive }) => {
    if (isActive) {
      syncNativeUpiNow();
    }
  });

  return () => {
    txListener.then((h) => h.remove()).catch(() => {});
    stateListener.then((h) => h.remove()).catch(() => {});
  };
}
