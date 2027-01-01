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
  type ParsedUpiEvent,
  type UpiAppId,
} from "./upi-parser";
import {
  computeUpiExpenseSpend,
  enqueuePendingUpiDraft,
  getUpiSettings,
  type UpiSettings,
} from "./upi-storage";
import { formatCurrency, generateId } from "./utils";

export interface NativeUpiStatus {
  supported: boolean;
  permissionGranted: boolean;
  enabled: boolean;
  trackIncome: boolean;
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
  timestamp: number;
  fingerprint: string;
}

interface UpiTrackerNativePlugin {
  getStatus(): Promise<NativeUpiStatus>;
  openNotificationAccessSettings(): Promise<{ opened: boolean }>;
  setConfig(options: {
    enabled?: boolean;
    trackIncome?: boolean;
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

  const appId = event.upiAppId as UpiAppId;
  const appLabel = event.upiAppLabel || UPI_APP_BY_ID[appId]?.label || "UPI";
  const partyType = event.partyType === "merchant" ? "merchant" : "person";
  const suggestion = suggestCategoryForUpi(
    event.merchant,
    event.type,
    partyType,
    getCustomCategories(),
  );
  const isoDate = new Date(event.timestamp || Date.now()).toISOString();
  const profile = getProfile();
  const currency = profile?.currency || "₹";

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
      toast.success(`UPI auto-saved: ${formatCurrency(event.amount, currency)} (${event.merchant})`);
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
    date: isoDate,
    fingerprint: event.fingerprint,
  });

  if (!added) return "skipped";
  if (options?.sourceMode === "live") {
    toast.info(`New UPI payment detected: ${formatCurrency(event.amount, currency)} from ${appLabel}`);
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

  // Sync current JS preferences down to native store and drain any background events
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
