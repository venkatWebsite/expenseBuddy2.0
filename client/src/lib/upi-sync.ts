import { Capacitor } from "@capacitor/core";
import { App as CapApp } from "@capacitor/app";
import { toast } from "sonner";
import {
  fetchLinkedEmailTransactions,
  getEmailSyncStatus,
  type EmailFetchSummary,
} from "./email-sync";
import { getNativeUpiStatus, syncNativeUpiNow, type NativeUpiStatus } from "./upi-bridge";
import { getUpiSettings, recordLocalAutoSyncAt } from "./upi-storage";

export const AUTO_SYNC_INTERVAL_MS = 12 * 60 * 60 * 1000;
const AUTO_SYNC_CHECK_INTERVAL_MS = 15 * 60 * 1000;
const AUTO_SYNC_STARTUP_DELAY_MS = 2_500;

export function shouldRunAutoSync(
  lastSyncAt: number | undefined,
  nowMs: number,
  intervalMs: number = AUTO_SYNC_INTERVAL_MS,
): boolean {
  if (!lastSyncAt || lastSyncAt <= 0 || !Number.isFinite(lastSyncAt)) return true;
  return nowMs - lastSyncAt >= intervalMs;
}

export interface UnifiedUpiSyncResult {
  nativeSupported: boolean;
  nativeScannedActive: number;
  nativeImported: number;
  nativeStatus: NativeUpiStatus | null;
  emailAttempted: boolean;
  emailSummary: EmailFetchSummary | null;
  totalNewPayments: number;
}

/**
 * Unified one-tap / scheduled sync:
 * 1) On Android, rebinds the NotificationListenerService if needed, scans active notifications,
 *    and drains any queued UPI/bank alerts.
 * 2) If a verified email account (e.g. Google Gmail SSO) is linked, fetches Last 24 Hours alerts.
 */
export async function syncAllUpiTransactions(): Promise<UnifiedUpiSyncResult> {
  const isNative = Capacitor.isNativePlatform();
  let nativeScannedActive = 0;
  let nativeImported = 0;
  let nativeStatus: NativeUpiStatus | null = null;

  if (isNative) {
    const nativeRes = await syncNativeUpiNow();
    nativeScannedActive = nativeRes.scannedActiveCount;
    nativeImported = nativeRes.importedCount;
    nativeStatus = nativeRes.status || (await getNativeUpiStatus());
  }

  let emailAttempted = false;
  let emailSummary: EmailFetchSummary | null = null;
  try {
    const emailStatus = await getEmailSyncStatus();
    if (emailStatus.linked && emailStatus.verified && !emailStatus.needsReauth) {
      emailAttempted = true;
      emailSummary = await fetchLinkedEmailTransactions({ preset: "24h" });
    }
  } catch {
    emailSummary = null;
  }

  const emailNew = emailSummary?.ok
    ? emailSummary.importedCount + emailSummary.queuedCount
    : 0;

  if (!emailAttempted || emailSummary?.ok) {
    recordLocalAutoSyncAt(Date.now());
  }

  return {
    nativeSupported: isNative,
    nativeScannedActive,
    nativeImported,
    nativeStatus,
    emailAttempted,
    emailSummary,
    totalNewPayments: nativeImported + emailNew,
  };
}

let autoSyncInFlight = false;

export async function runScheduledAutoSyncIfDue(): Promise<boolean> {
  if (autoSyncInFlight) return false;
  const settings = getUpiSettings();
  if (!settings.autoSync12h) return false;

  const isNative = Capacitor.isNativePlatform();
  let nativeStatus: NativeUpiStatus | null = null;
  if (isNative) {
    nativeStatus = await getNativeUpiStatus().catch(() => null);
  }
  const emailStatus = await getEmailSyncStatus().catch(() => ({
    linked: false,
    verified: false,
    needsReauth: false,
    lastSyncAt: undefined,
  }));

  const emailReady = Boolean(emailStatus.linked && emailStatus.verified && !emailStatus.needsReauth);
  const nativeReady = Boolean(isNative && settings.enabled && nativeStatus?.permissionGranted);
  if (!emailReady && !nativeReady) return false;

  const latestSync = Math.max(
    settings.lastAutoSyncAt || 0,
    nativeStatus?.lastAutoSyncAt || 0,
    emailStatus.lastSyncAt || 0,
  );
  if (!shouldRunAutoSync(latestSync > 0 ? latestSync : undefined, Date.now())) {
    return false;
  }

  autoSyncInFlight = true;
  try {
    const res = await syncAllUpiTransactions();
    if (res.totalNewPayments > 0) {
      toast.success(
        `Auto-synced ${res.totalNewPayments} new payment${res.totalNewPayments === 1 ? "" : "s"}`,
      );
    }
    return true;
  } catch {
    return false;
  } finally {
    autoSyncInFlight = false;
  }
}

export function startUpiAutoSyncScheduler(): () => void {
  if (typeof window === "undefined") return () => {};

  const startupTimer = window.setTimeout(() => {
    runScheduledAutoSyncIfDue();
  }, AUTO_SYNC_STARTUP_DELAY_MS);

  const intervalId = window.setInterval(() => {
    runScheduledAutoSyncIfDue();
  }, AUTO_SYNC_CHECK_INTERVAL_MS);

  const handleVisibility = () => {
    if (document.visibilityState === "visible") {
      runScheduledAutoSyncIfDue();
    }
  };
  document.addEventListener("visibilitychange", handleVisibility);

  const appStateHandle = Capacitor.isNativePlatform()
    ? CapApp.addListener("appStateChange", ({ isActive }) => {
        if (isActive) {
          runScheduledAutoSyncIfDue();
        }
      })
    : null;

  return () => {
    window.clearTimeout(startupTimer);
    window.clearInterval(intervalId);
    document.removeEventListener("visibilitychange", handleVisibility);
    if (appStateHandle) {
      appStateHandle.then((h) => h.remove()).catch(() => {});
    }
  };
}
