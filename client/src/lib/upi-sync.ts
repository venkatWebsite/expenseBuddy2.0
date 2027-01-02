import { Capacitor } from "@capacitor/core";
import { fetchLinkedEmailTransactions, getEmailSyncStatus, type EmailFetchSummary } from "./email-sync";
import { getNativeUpiStatus, syncNativeUpiNow, type NativeUpiStatus } from "./upi-bridge";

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
 * Unified one-tap sync:
 * 1) On Android, rebinds the NotificationListenerService if needed, scans active notifications,
 *    and drains any queued UPI/bank alerts.
 * 2) If a verified email account (e.g. Google Gmail SSO) is linked, fetches Today's alerts.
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
      emailSummary = await fetchLinkedEmailTransactions({ preset: "today" });
    }
  } catch {
    emailSummary = null;
  }

  const emailNew = emailSummary?.ok
    ? emailSummary.importedCount + emailSummary.queuedCount
    : 0;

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
