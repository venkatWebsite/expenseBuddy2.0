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

export interface NativeUpiStatus {
  supported: boolean;
  permissionGranted: boolean;
  enabled: boolean;
  trackIncome: boolean;
  trackBankApps: boolean;
  trackBankEmails: boolean;
  pendingCount: number;
  enabledPackages: string[];
}

interface RawNativeUpiEvent {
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
  setConfig(options: {
    enabled?: boolean;
    trackIncome?: boolean;
    trackBankApps?: boolean;
    trackBankEmails?: boolean;
    enabledPackages?: string[];
  }): Promise<NativeUpiStatus>;
  drainPendingTransactions(): Promise<{ items: RawNativeUpiEvent[] }>;
  clearAllUpiData(): Promise<{ ok: boolean }>;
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
      enabled: local.enabled,
      trackIncome: local.trackIncome,
      trackBankApps: local.trackBankApps,
      trackBankEmails: local.trackBankEmails,
      pendingCount: 0,
      enabledPackages: [],
    };
  }

  try {
    return await UpiTracker.getStatus();
  } catch {
    return {
      supported: false,
      permissionGranted: false,
      enabled: false,
      trackIncome: true,
      trackBankApps: false,
      trackBankEmails: false,
      pendingCount: 0,
      enabledPackages: [],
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

export async function syncNativeUpiConfig(settings: UpiSettings): Promise<NativeUpiStatus | null> {
  if (!Capacitor.isNativePlatform()) return null;
  const enabledPackages = settings.enabledAppIds
    .map((id) => UPI_APP_BY_ID[id]?.packageName)
    .filter((pkg): pkg is string => Boolean(pkg));

  try {
    return await UpiTracker.setConfig({
      enabled: settings.enabled,
      trackIncome: settings.trackIncome,
      trackBankApps: settings.trackBankApps,
      trackBankEmails: settings.trackBankEmails,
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

export function processDetectedUpiEvent(
  event: ParsedUpiEvent | RawNativeUpiEvent,
  options?: { sourceMode?: "live" | "paste" },
): "saved" | "queued" | "skipped" {
  const settings = getUpiSettings();
  if (event.type === "income" && !settings.trackIncome) {
    return "skipped";
  }

  const appId = event.upiAppId as AlertSourceId;
  const appLabel =
    event.upiAppLabel ||
    (appId === "bank_email"
      ? "Bank Email"
      : appId === "bank_app"
        ? "Bank App"
        : UPI_APP_BY_ID[appId as UpiAppId]?.label || "UPI");
  const sourceKind: AlertSourceKind =
    event.sourceKind ||
    (appId === "bank_email" ? "bank_email" : appId === "bank_app" ? "bank_app" : "upi_app");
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
    if (event.type === "expense") {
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

export async function drainNativeUpiQueue(): Promise<number> {
  if (!Capacitor.isNativePlatform()) return 0;
  try {
    const res = await UpiTracker.drainPendingTransactions();
    const items = Array.isArray(res?.items) ? res.items : [];
    let processed = 0;
    for (const item of items) {
      const outcome = processDetectedUpiEvent(item, { sourceMode: "live" });
      if (outcome !== "skipped") processed += 1;
    }
    return processed;
  } catch {
    return 0;
  }
}

export function startNativeUpiListeners(): () => void {
  if (!Capacitor.isNativePlatform()) return () => {};

  syncNativeUpiConfig(getUpiSettings()).then(() => {
    drainNativeUpiQueue();
  });

  const txListener = UpiTracker.addListener("upiTransactionDetected", (event) => {
    processDetectedUpiEvent(event, { sourceMode: "live" });
  });

  const stateListener = CapApp.addListener("appStateChange", ({ isActive }) => {
    if (isActive) {
      drainNativeUpiQueue();
    }
  });

  return () => {
    txListener.then((h) => h.remove()).catch(() => {});
    stateListener.then((h) => h.remove()).catch(() => {});
  };
}
