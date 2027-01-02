import { startOfWeek, endOfWeek, startOfMonth, endOfMonth } from "date-fns";
import {
  UPI_PENDING_KEY,
  UPI_SETTINGS_KEY,
  getTransactions,
  saveTransaction,
} from "./storage";
import {
  UPI_APPS,
  type AlertSourceId,
  type AlertSourceKind,
  type UpiAppId,
} from "./upi-parser";
import type { Transaction } from "./mock-data";
import { generateId } from "./utils";

export const UPI_UPDATED_EVENT = "expense-buddy:upi-updated";
const CROSS_SOURCE_WINDOW_MS = 120_000;
const EMAIL_CROSS_SOURCE_WINDOW_MS = 600_000;

function getCrossSourceWindowMs(sourceA?: string, sourceB?: string): number {
  return sourceA === "bank_email" || sourceB === "bank_email"
    ? EMAIL_CROSS_SOURCE_WINDOW_MS
    : CROSS_SOURCE_WINDOW_MS;
}

export interface UpiSettings {
  enabled: boolean;
  autoSave: boolean;
  trackIncome: boolean;
  trackBankSms: boolean;
  trackBankApps: boolean;
  trackBankEmails: boolean;
  autoSync12h: boolean;
  lastAutoSyncAt?: number;
  enabledAppIds: UpiAppId[];
  consentAcceptedAt?: string;
  settingsVersion?: number;
}

export interface PendingUpiTransaction {
  id: string;
  amount: number;
  type: "expense" | "income";
  merchant: string;
  partyType: "merchant" | "person";
  category: string;
  icon: string;
  color: string;
  upiAppId: AlertSourceId;
  upiApp: string;
  sourceKind?: AlertSourceKind;
  date: string; // ISO string
  fingerprint: string;
  crossSourceKey?: string;
}

export const DEFAULT_ENABLED_UPI_APP_IDS: UpiAppId[] = ["google_pay", "phonepe", "paytm"];

export const DEFAULT_UPI_SETTINGS: UpiSettings = {
  enabled: false,
  autoSave: true, // Auto-Save by default so Balance & Recent History update live
  trackIncome: true,
  trackBankSms: false, // Enabled on consent opt-in (zero READ_SMS, DLT verified)
  trackBankApps: false, // Enabled on consent opt-in
  trackBankEmails: false, // Enabled on consent opt-in (RBI <= ₹500 fallback)
  autoSync12h: true,
  enabledAppIds: [...DEFAULT_ENABLED_UPI_APP_IDS],
  settingsVersion: 2,
};

const ALL_VALID_APP_IDS = new Set<UpiAppId>(UPI_APPS.map((a) => a.id));

function safeParseJson<T>(raw: string | null, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function emitUpiUpdated() {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(UPI_UPDATED_EVENT));
  }
}

export function getUpiSettings(): UpiSettings {
  const parsed = safeParseJson<Partial<UpiSettings> | null>(
    localStorage.getItem(UPI_SETTINGS_KEY),
    null,
  );
  if (!parsed) {
    return {
      ...DEFAULT_UPI_SETTINGS,
      enabledAppIds: [...DEFAULT_ENABLED_UPI_APP_IDS],
    };
  }
  const validIds = Array.isArray(parsed.enabledAppIds)
    ? parsed.enabledAppIds.filter((id): id is UpiAppId => ALL_VALID_APP_IDS.has(id as UpiAppId))
    : [...DEFAULT_ENABLED_UPI_APP_IDS];

  const base: UpiSettings = {
    enabled: Boolean(parsed.enabled),
    autoSave: parsed.autoSave ?? true,
    trackIncome: parsed.trackIncome ?? true,
    trackBankSms: Boolean(parsed.trackBankSms),
    trackBankApps: Boolean(parsed.trackBankApps),
    trackBankEmails: Boolean(parsed.trackBankEmails),
    autoSync12h: parsed.autoSync12h ?? true,
    lastAutoSyncAt:
      typeof parsed.lastAutoSyncAt === "number" && parsed.lastAutoSyncAt > 0
        ? parsed.lastAutoSyncAt
        : undefined,
    enabledAppIds: validIds,
    consentAcceptedAt:
      typeof parsed.consentAcceptedAt === "string" ? parsed.consentAcceptedAt : undefined,
    settingsVersion: typeof parsed.settingsVersion === "number" ? parsed.settingsVersion : 1,
  };

  if ((base.settingsVersion ?? 1) < 2) {
    const migrated: UpiSettings =
      base.enabled || Boolean(base.consentAcceptedAt)
        ? {
            ...base,
            trackBankSms: true,
            trackBankApps: true,
            trackBankEmails: true,
            autoSave: true,
            settingsVersion: 2,
          }
        : {
            ...base,
            autoSave: true,
            settingsVersion: 2,
          };
    try {
      localStorage.setItem(UPI_SETTINGS_KEY, JSON.stringify(migrated));
    } catch {
      // ignore storage errors
    }
    return migrated;
  }

  return base;
}

export function saveUpiSettings(settings: UpiSettings) {
  localStorage.setItem(
    UPI_SETTINGS_KEY,
    JSON.stringify({ ...settings, settingsVersion: 2 }),
  );
  emitUpiUpdated();
}

export function recordLocalAutoSyncAt(ts: number = Date.now()) {
  const current = getUpiSettings();
  saveUpiSettings({ ...current, lastAutoSyncAt: ts });
}

export function getPendingUpiDrafts(): PendingUpiTransaction[] {
  const parsed = safeParseJson<unknown>(localStorage.getItem(UPI_PENDING_KEY), []);
  if (!Array.isArray(parsed)) return [];
  return parsed.filter(
    (d): d is PendingUpiTransaction =>
      Boolean(d) &&
      typeof d === "object" &&
      typeof (d as PendingUpiTransaction).id === "string" &&
      typeof (d as PendingUpiTransaction).amount === "number" &&
      Number.isFinite((d as PendingUpiTransaction).amount),
  );
}

function savePendingDrafts(drafts: PendingUpiTransaction[]) {
  localStorage.setItem(UPI_PENDING_KEY, JSON.stringify(drafts.slice(0, 100)));
  emitUpiUpdated();
}

function inferSourceKind(upiAppId?: string, explicit?: AlertSourceKind): AlertSourceKind {
  if (explicit) return explicit;
  if (upiAppId === "bank_email") return "bank_email";
  if (upiAppId === "bank_app") return "bank_app";
  if (upiAppId === "bank_sms_alert") return "bank_sms_alert";
  return "upi_app";
}

export function hasCrossSourceDuplicate(candidate: {
  type: "expense" | "income";
  amount: number;
  upiAppId: string;
  sourceKind?: AlertSourceKind;
  timestamp: number;
  crossSourceKey?: string;
}): boolean {
  const crossKey = candidate.crossSourceKey || `${candidate.type}|${candidate.amount.toFixed(2)}`;
  const candKind = inferSourceKind(candidate.upiAppId, candidate.sourceKind);

  const existingDrafts = getPendingUpiDrafts();
  for (const d of existingDrafts) {
    const dCross = d.crossSourceKey || `${d.type}|${d.amount.toFixed(2)}`;
    const dTime = new Date(d.date).getTime();
    const dKind = inferSourceKind(d.upiAppId, d.sourceKind);
    const diffSource = dKind !== candKind || d.upiAppId !== candidate.upiAppId;
    if (
      diffSource &&
      dCross === crossKey &&
      Number.isFinite(dTime) &&
      Math.abs(candidate.timestamp - dTime) <= getCrossSourceWindowMs(candKind, dKind)
    ) {
      return true;
    }
  }

  const existingTransactions = getTransactions();
  for (const t of existingTransactions) {
    if (t.source !== "upi") continue;
    const tCross = `${t.type}|${t.amount.toFixed(2)}`;
    const tTime = new Date(t.date).getTime();
    const tKind = inferSourceKind(t.upiAppId);
    const diffSource = tKind !== candKind || t.upiAppId !== candidate.upiAppId;
    if (
      diffSource &&
      tCross === crossKey &&
      Number.isFinite(tTime) &&
      Math.abs(candidate.timestamp - tTime) <= getCrossSourceWindowMs(candKind, tKind)
    ) {
      return true;
    }
  }

  return false;
}

export function enqueuePendingUpiDraft(
  draft: Omit<PendingUpiTransaction, "id">,
): { added: boolean; draft?: PendingUpiTransaction } {
  const existingDrafts = getPendingUpiDrafts();
  if (existingDrafts.some((d) => d.fingerprint === draft.fingerprint)) {
    return { added: false };
  }
  const existingTransactions = getTransactions();
  if (existingTransactions.some((t) => t.upiFingerprint === draft.fingerprint)) {
    return { added: false };
  }
  const ts = new Date(draft.date).getTime();
  if (
    Number.isFinite(ts) &&
    hasCrossSourceDuplicate({
      type: draft.type,
      amount: draft.amount,
      upiAppId: draft.upiAppId,
      sourceKind: draft.sourceKind,
      timestamp: ts,
      crossSourceKey: draft.crossSourceKey,
    })
  ) {
    return { added: false };
  }
  const item: PendingUpiTransaction = { ...draft, id: generateId() };
  savePendingDrafts([item, ...existingDrafts]);
  return { added: true, draft: item };
}

export function getPendingUpiDraftById(id: string): PendingUpiTransaction | undefined {
  return getPendingUpiDrafts().find((d) => d.id === id);
}

export function dismissPendingUpiDraft(id: string): PendingUpiTransaction[] {
  const filtered = getPendingUpiDrafts().filter((d) => d.id !== id);
  savePendingDrafts(filtered);
  return filtered;
}

export function approvePendingUpiDraft(
  id: string,
  overrides?: Partial<Pick<Transaction, "category" | "icon" | "color" | "note" | "amount" | "type" | "date">>,
): Transaction | null {
  const drafts = getPendingUpiDrafts();
  const target = drafts.find((d) => d.id === id);
  if (!target) return null;

  const tx: Transaction = {
    id: generateId(),
    amount: overrides?.amount ?? target.amount,
    type: overrides?.type ?? target.type,
    category: overrides?.category ?? target.category,
    icon: overrides?.icon ?? target.icon,
    color: overrides?.color ?? target.color,
    note: overrides?.note ?? target.merchant,
    date: overrides?.date ?? target.date,
    source: "upi",
    upiApp: target.upiApp,
    upiAppId: target.upiAppId,
    partyType: target.partyType,
    upiFingerprint: target.fingerprint,
  };

  saveTransaction(tx);
  savePendingDrafts(drafts.filter((d) => d.id !== id));
  return tx;
}

export function approveAllPendingUpiDrafts(): Transaction[] {
  const drafts = getPendingUpiDrafts();
  const saved: Transaction[] = [];
  for (const draft of drafts) {
    const tx: Transaction = {
      id: generateId(),
      amount: draft.amount,
      type: draft.type,
      category: draft.category,
      icon: draft.icon,
      color: draft.color,
      note: draft.merchant,
      date: draft.date,
      source: "upi",
      upiApp: draft.upiApp,
      upiAppId: draft.upiAppId,
      partyType: draft.partyType,
      upiFingerprint: draft.fingerprint,
    };
    if (saveTransaction(tx)) {
      saved.push(tx);
    }
  }
  savePendingDrafts([]);
  return saved;
}

export function computeUpiExpenseSpend(
  transactions: Transaction[],
  period: "weekly" | "monthly",
  referenceDate: Date = new Date(),
): number {
  const start =
    period === "weekly"
      ? startOfWeek(referenceDate, { weekStartsOn: 1 })
      : startOfMonth(referenceDate);
  const end =
    period === "weekly"
      ? endOfWeek(referenceDate, { weekStartsOn: 1 })
      : endOfMonth(referenceDate);

  return transactions
    .filter((t) => {
      if (t.type !== "expense") return false;
      if (t.source !== "upi") return false;
      const d = new Date(t.date);
      return d >= start && d <= end;
    })
    .reduce((sum, t) => sum + t.amount, 0);
}

export function clearUpiLocalStorage() {
  localStorage.removeItem(UPI_SETTINGS_KEY);
  localStorage.removeItem(UPI_PENDING_KEY);
  emitUpiUpdated();
}
