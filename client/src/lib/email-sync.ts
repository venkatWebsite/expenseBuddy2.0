import { Capacitor } from "@capacitor/core";
import { normalizeImapPassword } from "@shared/email-mime";
import { authFetch } from "./auth";
import { EMAIL_SYNC_META_KEY, EMAIL_SYNC_SESSION_PASS_KEY } from "./storage";
import {
  connectNativeGmailSso,
  fetchNativeEmailTransactions,
  getNativeEmailLinkStatus,
  linkNativeEmailAccount,
  processDetectedUpiEvent,
  unlinkNativeEmailAccount,
  verifyNativeEmailConnection,
  type RawNativeUpiEvent,
} from "./upi-bridge";

export const EMAIL_SYNC_UPDATED_EVENT = "expense-buddy:email-sync-updated";
export type DateRangePreset = "24h" | "today" | "7d" | "month" | "custom";

export interface EmailSyncStatus {
  linked: boolean;
  verified: boolean;
  needsReauth?: boolean;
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

export interface EmailFetchSummary {
  ok: boolean;
  scannedInRange: number;
  verifiedBankCount?: number;
  matchedAlerts: number;
  importedCount: number;
  queuedCount: number;
  duplicateCount: number;
  skippedIncomeCount: number;
  error?: string;
}

interface StoredWebEmailMeta {
  email: string;
  provider: string;
  host: string;
  port: number;
  verified: boolean;
  verifiedAt?: number;
  lastSyncAt?: number;
  lastSyncCount?: number;
  lastError?: string;
  totalMessages?: number;
}

const ONE_DAY_MS = 86_400_000;
const MAX_RANGE_DAYS = 90;

function emitEmailSyncUpdated() {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(EMAIL_SYNC_UPDATED_EVENT));
  }
}

function readWebMeta(): StoredWebEmailMeta | null {
  try {
    const raw = localStorage.getItem(EMAIL_SYNC_META_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredWebEmailMeta>;
    if (!parsed.email || !parsed.host) return null;
    return {
      email: parsed.email,
      provider: parsed.provider || "custom",
      host: parsed.host,
      port: Number(parsed.port) || 993,
      verified: Boolean(parsed.verified),
      verifiedAt: typeof parsed.verifiedAt === "number" ? parsed.verifiedAt : undefined,
      lastSyncAt: typeof parsed.lastSyncAt === "number" ? parsed.lastSyncAt : undefined,
      lastSyncCount: typeof parsed.lastSyncCount === "number" ? parsed.lastSyncCount : undefined,
      lastError: typeof parsed.lastError === "string" ? parsed.lastError : undefined,
      totalMessages: typeof parsed.totalMessages === "number" ? parsed.totalMessages : undefined,
    };
  } catch {
    return null;
  }
}

function writeWebMeta(meta: StoredWebEmailMeta) {
  try {
    localStorage.setItem(EMAIL_SYNC_META_KEY, JSON.stringify(meta));
  } catch {
    // ignore storage errors
  }
}

function readSessionPassword(): string | null {
  try {
    return sessionStorage.getItem(EMAIL_SYNC_SESSION_PASS_KEY);
  } catch {
    return null;
  }
}

function writeSessionPassword(pass: string) {
  try {
    sessionStorage.setItem(EMAIL_SYNC_SESSION_PASS_KEY, pass);
  } catch {
    // ignore storage errors
  }
}

function clearWebStorage() {
  try {
    localStorage.removeItem(EMAIL_SYNC_META_KEY);
  } catch {
    // ignore storage errors
  }
  try {
    sessionStorage.removeItem(EMAIL_SYNC_SESSION_PASS_KEY);
  } catch {
    // ignore storage errors
  }
}

function parseLocalDateInput(dateStr: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec((dateStr || "").trim());
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  const d = new Date(year, month - 1, day);
  if (d.getFullYear() !== year || d.getMonth() !== month - 1 || d.getDate() !== day) {
    return null;
  }
  return d;
}

export function computeDateRangeBounds(opts: {
  preset: DateRangePreset;
  fromDate?: string;
  toDate?: string;
}):
  | { ok: true; fromStartMs: number; toEndMs: number; label: string }
  | { ok: false; error: string } {
  const now = new Date();
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);
  const todayEnd = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);

  if (opts.preset === "24h") {
    return {
      ok: true,
      fromStartMs: now.getTime() - ONE_DAY_MS,
      toEndMs: now.getTime() + 300_000,
      label: "Last 24 Hours",
    };
  }
  if (opts.preset === "today") {
    return {
      ok: true,
      fromStartMs: todayStart.getTime(),
      toEndMs: todayEnd.getTime(),
      label: "Today",
    };
  }
  if (opts.preset === "7d") {
    const start = new Date(todayStart.getTime() - 6 * ONE_DAY_MS);
    return {
      ok: true,
      fromStartMs: start.getTime(),
      toEndMs: todayEnd.getTime(),
      label: "Last 7 Days",
    };
  }
  if (opts.preset === "month") {
    const start = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0);
    return {
      ok: true,
      fromStartMs: start.getTime(),
      toEndMs: todayEnd.getTime(),
      label: "This Month",
    };
  }

  const fromParsed = parseLocalDateInput(opts.fromDate || "");
  const toParsed = parseLocalDateInput(opts.toDate || "");
  if (!fromParsed || !toParsed) {
    return { ok: false, error: "Please choose valid From and To dates." };
  }
  const fromStartMs = new Date(
    fromParsed.getFullYear(),
    fromParsed.getMonth(),
    fromParsed.getDate(),
    0,
    0,
    0,
    0,
  ).getTime();
  const toEndMs = new Date(
    toParsed.getFullYear(),
    toParsed.getMonth(),
    toParsed.getDate(),
    23,
    59,
    59,
    999,
  ).getTime();

  if (fromStartMs > toEndMs) {
    return { ok: false, error: "From date cannot be after To date." };
  }
  if (toEndMs - fromStartMs > MAX_RANGE_DAYS * ONE_DAY_MS) {
    return { ok: false, error: `Maximum fetch range is ${MAX_RANGE_DAYS} days.` };
  }
  return {
    ok: true,
    fromStartMs,
    toEndMs,
    label: `${opts.fromDate} → ${opts.toDate}`,
  };
}

export async function getEmailSyncStatus(): Promise<EmailSyncStatus> {
  if (Capacitor.isNativePlatform()) {
    const native = await getNativeEmailLinkStatus();
    return { ...native };
  }
  const meta = readWebMeta();
  if (!meta) {
    return { linked: false, verified: false };
  }
  const pass = readSessionPassword();
  if (!pass) {
    return {
      linked: true,
      verified: false,
      needsReauth: true,
      email: meta.email,
      provider: meta.provider,
      host: meta.host,
      port: meta.port,
      verifiedAt: meta.verifiedAt,
      lastSyncAt: meta.lastSyncAt,
      lastSyncCount: meta.lastSyncCount,
      lastError: meta.lastError,
      totalMessages: meta.totalMessages,
    };
  }
  return {
    linked: true,
    verified: meta.verified,
    needsReauth: false,
    email: meta.email,
    provider: meta.provider,
    host: meta.host,
    port: meta.port,
    verifiedAt: meta.verifiedAt,
    lastSyncAt: meta.lastSyncAt,
    lastSyncCount: meta.lastSyncCount,
    lastError: meta.lastError,
    totalMessages: meta.totalMessages,
  };
}

export async function connectGmailWithSso(): Promise<{
  ok: boolean;
  cancelled?: boolean;
  totalMessages?: number;
  error?: string;
  errorCode?: string;
  signingSha1?: string;
  status?: EmailSyncStatus;
}> {
  if (!Capacitor.isNativePlatform()) {
    return {
      ok: false,
      error:
        "Passwordless Google Gmail SSO runs natively on the Expense Buddy Android app via Google Play Services — no password is ever requested.",
    };
  }
  const res = await connectNativeGmailSso();
  emitEmailSyncUpdated();
  return res;
}

export async function linkEmailAccount(options: {
  email: string;
  host: string;
  port: number;
  provider: string;
  password: string;
}): Promise<{
  ok: boolean;
  totalMessages?: number;
  error?: string;
  status?: EmailSyncStatus;
}> {
  const email = options.email.trim();
  const host = options.host.trim();
  const port = Number(options.port) || 993;
  const provider = options.provider || "custom";
  const normalizedPass = normalizeImapPassword(options.password, host);

  if (Capacitor.isNativePlatform()) {
    const res = await linkNativeEmailAccount({
      email,
      host,
      port,
      provider,
      password: normalizedPass,
    });
    emitEmailSyncUpdated();
    return res;
  }

  try {
    const resp = await authFetch("/api/email/verify", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, host, port, password: normalizedPass }),
    });
    const data = await resp.json().catch(() => null);
    if (!resp.ok || !data?.ok) {
      return {
        ok: false,
        error: data?.error || "Could not verify IMAP connection. Check host and App Password.",
      };
    }

    const meta: StoredWebEmailMeta = {
      email,
      provider,
      host,
      port,
      verified: true,
      verifiedAt: Date.now(),
      totalMessages: typeof data.totalMessages === "number" ? data.totalMessages : undefined,
      lastError: undefined,
    };
    writeWebMeta(meta);
    writeSessionPassword(normalizedPass);
    const status = await getEmailSyncStatus();
    emitEmailSyncUpdated();
    return {
      ok: true,
      totalMessages: data.totalMessages,
      status,
    };
  } catch {
    return {
      ok: false,
      error: "Could not reach the email verification service.",
    };
  }
}

export async function verifyEmailConnection(): Promise<{
  ok: boolean;
  totalMessages?: number;
  error?: string;
  status?: EmailSyncStatus;
}> {
  if (Capacitor.isNativePlatform()) {
    const res = await verifyNativeEmailConnection();
    emitEmailSyncUpdated();
    return res;
  }

  const meta = readWebMeta();
  const pass = readSessionPassword();
  if (!meta || !pass) {
    return {
      ok: false,
      error: "Session expired — please re-enter your App Password to verify.",
      status: await getEmailSyncStatus(),
    };
  }

  try {
    const resp = await authFetch("/api/email/verify", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: meta.email,
        host: meta.host,
        port: meta.port,
        password: pass,
      }),
    });
    const data = await resp.json().catch(() => null);
    const ok = Boolean(resp.ok && data?.ok);
    const error = ok ? undefined : data?.error || "Connection check failed.";
    writeWebMeta({
      ...meta,
      verified: ok,
      verifiedAt: ok ? Date.now() : meta.verifiedAt,
      totalMessages: ok && typeof data?.totalMessages === "number" ? data.totalMessages : meta.totalMessages,
      lastError: error,
    });
    const status = await getEmailSyncStatus();
    emitEmailSyncUpdated();
    return {
      ok,
      totalMessages: data?.totalMessages,
      error,
      status,
    };
  } catch {
    const error = "Could not reach the email verification service.";
    writeWebMeta({ ...meta, verified: false, lastError: error });
    const status = await getEmailSyncStatus();
    emitEmailSyncUpdated();
    return { ok: false, error, status };
  }
}

export async function unlinkEmailAccount(): Promise<void> {
  if (Capacitor.isNativePlatform()) {
    try {
      await unlinkNativeEmailAccount();
    } catch {
      // ignore native unlink failure
    }
    emitEmailSyncUpdated();
    return;
  }
  clearWebStorage();
  emitEmailSyncUpdated();
}

export async function fetchLinkedEmailTransactions(opts: {
  preset: DateRangePreset;
  fromDate?: string;
  toDate?: string;
}): Promise<EmailFetchSummary> {
  const bounds = computeDateRangeBounds(opts);
  if (!bounds.ok) {
    return {
      ok: false,
      scannedInRange: 0,
      matchedAlerts: 0,
      importedCount: 0,
      queuedCount: 0,
      duplicateCount: 0,
      skippedIncomeCount: 0,
      error: bounds.error,
    };
  }

  let scannedInRange = 0;
  let verifiedBankCount: number | undefined;
  let matchedAlerts = 0;
  let items: RawNativeUpiEvent[] = [];

  if (Capacitor.isNativePlatform()) {
    try {
      const res = await fetchNativeEmailTransactions({
        fromStartMs: bounds.fromStartMs,
        toEndMs: bounds.toEndMs,
      });
      if (!res?.ok) {
        emitEmailSyncUpdated();
        return {
          ok: false,
          scannedInRange: 0,
          matchedAlerts: 0,
          importedCount: 0,
          queuedCount: 0,
          duplicateCount: 0,
          skippedIncomeCount: 0,
          error: res?.error || "Could not fetch email alerts.",
        };
      }
      scannedInRange = res.scannedInRange || 0;
      verifiedBankCount =
        typeof res.verifiedBankCount === "number" ? res.verifiedBankCount : undefined;
      matchedAlerts = res.matchedAlerts || 0;
      items = Array.isArray(res.items) ? res.items : [];
    } catch {
      return {
        ok: false,
        scannedInRange: 0,
        matchedAlerts: 0,
        importedCount: 0,
        queuedCount: 0,
        duplicateCount: 0,
        skippedIncomeCount: 0,
        error: "Could not fetch email alerts from device.",
      };
    }
  } else {
    const meta = readWebMeta();
    const pass = readSessionPassword();
    if (!meta || !pass) {
      return {
        ok: false,
        scannedInRange: 0,
        matchedAlerts: 0,
        importedCount: 0,
        queuedCount: 0,
        duplicateCount: 0,
        skippedIncomeCount: 0,
        error: "Session expired — please re-enter your App Password to fetch emails.",
      };
    }

    try {
      const resp = await authFetch("/api/email/fetch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: meta.email,
          host: meta.host,
          port: meta.port,
          password: pass,
          fromStartMs: bounds.fromStartMs,
          toEndMs: bounds.toEndMs,
        }),
      });
      const data = await resp.json().catch(() => null);
      if (!resp.ok || !data?.ok) {
        const error = data?.error || "Failed to fetch emails.";
        writeWebMeta({ ...meta, lastError: error });
        emitEmailSyncUpdated();
        return {
          ok: false,
          scannedInRange: 0,
          matchedAlerts: 0,
          importedCount: 0,
          queuedCount: 0,
          duplicateCount: 0,
          skippedIncomeCount: 0,
          error,
        };
      }
      scannedInRange = Number(data.scannedInRange) || 0;
      matchedAlerts = Number(data.matchedAlerts) || 0;
      items = Array.isArray(data.items) ? data.items : [];
      writeWebMeta({
        ...meta,
        verified: true,
        lastSyncAt: Date.now(),
        lastSyncCount: items.length,
        lastError: undefined,
      });
    } catch {
      return {
        ok: false,
        scannedInRange: 0,
        matchedAlerts: 0,
        importedCount: 0,
        queuedCount: 0,
        duplicateCount: 0,
        skippedIncomeCount: 0,
        error: "Could not reach the email sync service.",
      };
    }
  }

  let importedCount = 0;
  let queuedCount = 0;
  let duplicateCount = 0;
  let skippedIncomeCount = 0;

  for (const item of items) {
    const outcome = processDetectedUpiEvent(item, { sourceMode: "batch" });
    if (outcome === "saved") importedCount += 1;
    else if (outcome === "queued") queuedCount += 1;
    else if (outcome === "skipped_income") skippedIncomeCount += 1;
    else duplicateCount += 1;
  }

  emitEmailSyncUpdated();
  return {
    ok: true,
    scannedInRange,
    verifiedBankCount,
    matchedAlerts,
    importedCount,
    queuedCount,
    duplicateCount,
    skippedIncomeCount,
  };
}
