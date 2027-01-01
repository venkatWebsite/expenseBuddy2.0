import { startOfWeek, endOfWeek, startOfMonth, endOfMonth } from "date-fns";
import {
  UPI_PENDING_KEY,
  UPI_SETTINGS_KEY,
  getTransactions,
  saveTransaction,
} from "./storage";
import { UPI_APPS, type UpiAppId } from "./upi-parser";
import type { Transaction } from "./mock-data";
import { generateId } from "./utils";

export const UPI_UPDATED_EVENT = "expense-buddy:upi-updated";

export interface UpiSettings {
  enabled: boolean;
  autoSave: boolean;
  trackIncome: boolean;
  enabledAppIds: UpiAppId[];
  consentAcceptedAt?: string;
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
  upiAppId: UpiAppId;
  upiApp: string;
  date: string; // ISO string
  fingerprint: string;
}

export const DEFAULT_UPI_SETTINGS: UpiSettings = {
  enabled: false,
  autoSave: false, // Review Inbox by default
  trackIncome: true,
  enabledAppIds: UPI_APPS.map((a) => a.id),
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
  if (!parsed) return { ...DEFAULT_UPI_SETTINGS };
  const validIds = Array.isArray(parsed.enabledAppIds)
    ? parsed.enabledAppIds.filter((id): id is UpiAppId => ALL_VALID_APP_IDS.has(id as UpiAppId))
    : DEFAULT_UPI_SETTINGS.enabledAppIds;

  return {
    enabled: Boolean(parsed.enabled),
    autoSave: Boolean(parsed.autoSave),
    trackIncome: parsed.trackIncome ?? true,
    enabledAppIds: validIds,
    consentAcceptedAt:
      typeof parsed.consentAcceptedAt === "string" ? parsed.consentAcceptedAt : undefined,
  };
}

export function saveUpiSettings(settings: UpiSettings) {
  localStorage.setItem(UPI_SETTINGS_KEY, JSON.stringify(settings));
  emitUpiUpdated();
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
