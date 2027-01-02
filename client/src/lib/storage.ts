import { Transaction, CATEGORIES } from "./mock-data";

const STORAGE_KEY = "expense_tracker_transactions";
const PROFILE_KEY = "expense_tracker_profile";
const CATEGORIES_KEY = "expense_tracker_categories";
export const UPI_SETTINGS_KEY = "expense_tracker_upi_settings";
export const UPI_PENDING_KEY = "expense_tracker_upi_pending";
export const EMAIL_SYNC_META_KEY = "expense_tracker_email_sync_meta";
export const EMAIL_SYNC_SESSION_PASS_KEY = "expense_tracker_email_sync_session_pass";

export const TRANSACTIONS_UPDATED_EVENT = "expense-buddy:transactions-updated";

export interface Category {
  id: string;
  name: string;
  icon: string;
  color: string;
}

export interface UserProfile {
  name: string;
  currency: string;
  googleEmail?: string;
  avatarDataUrl?: string;
  notificationsEnabled?: boolean;
  monthlyBudget?: number;
  upiSpendLimit?: number;
  upiSpendLimitPeriod?: "weekly" | "monthly";
}

function safeParseJson<T>(raw: string | null, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function emitTransactionsUpdated() {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(TRANSACTIONS_UPDATED_EVENT));
  }
}

function isSafeAvatarDataUrl(val: unknown): val is string {
  return (
    typeof val === "string" &&
    val.startsWith("data:image/") &&
    val.length <= 200_000
  );
}

export function getProfile(): UserProfile | null {
  const parsed = safeParseJson<UserProfile | null>(localStorage.getItem(PROFILE_KEY), null);
  if (!parsed || typeof parsed.name !== "string") return null;
  return {
    name: parsed.name,
    currency: parsed.currency || "₹",
    googleEmail:
      typeof parsed.googleEmail === "string" && parsed.googleEmail.includes("@")
        ? parsed.googleEmail
        : undefined,
    avatarDataUrl: isSafeAvatarDataUrl(parsed.avatarDataUrl) ? parsed.avatarDataUrl : undefined,
    notificationsEnabled: parsed.notificationsEnabled ?? true,
    monthlyBudget:
      typeof parsed.monthlyBudget === "number" && parsed.monthlyBudget > 0
        ? parsed.monthlyBudget
        : undefined,
    upiSpendLimit:
      typeof parsed.upiSpendLimit === "number" && parsed.upiSpendLimit > 0
        ? parsed.upiSpendLimit
        : undefined,
    upiSpendLimitPeriod:
      parsed.upiSpendLimitPeriod === "weekly" || parsed.upiSpendLimitPeriod === "monthly"
        ? parsed.upiSpendLimitPeriod
        : "monthly",
  };
}

export function saveProfile(profile: UserProfile) {
  const safe: UserProfile = {
    ...profile,
    avatarDataUrl: isSafeAvatarDataUrl(profile.avatarDataUrl) ? profile.avatarDataUrl : undefined,
  };
  localStorage.setItem(PROFILE_KEY, JSON.stringify(safe));
}

export function clearUserStorage() {
  localStorage.removeItem(PROFILE_KEY);
  localStorage.removeItem(STORAGE_KEY);
  localStorage.removeItem(CATEGORIES_KEY);
  localStorage.removeItem(UPI_SETTINGS_KEY);
  localStorage.removeItem(UPI_PENDING_KEY);
  localStorage.removeItem(EMAIL_SYNC_META_KEY);
  try {
    sessionStorage.removeItem(EMAIL_SYNC_SESSION_PASS_KEY);
  } catch {
    // ignore storage errors
  }
  emitTransactionsUpdated();
}

export function getCustomCategories(): Category[] {
  const parsed = safeParseJson<unknown>(localStorage.getItem(CATEGORIES_KEY), null);
  if (Array.isArray(parsed) && parsed.length > 0) {
    const list = parsed as Category[];
    // Ensure Transfers & P2P exists for upgraded v1/v2 users with saved category lists
    const hasTransfers = list.some(
      (c) => c.id === "transfers" || c.name.trim().toLowerCase() === "transfers & p2p",
    );
    if (!hasTransfers) {
      const transfersCat = CATEGORIES.find((c) => c.id === "transfers");
      if (transfersCat) return [...list, transfersCat];
    }
    return list;
  }
  return CATEGORIES;
}

export function saveCategory(category: Category): { saved: boolean; categories: Category[] } {
  const categories = [...getCustomCategories()];
  const trimmedName = category.name.trim();
  const exists = categories.some(
    (c) => c.name.trim().toLowerCase() === trimmedName.toLowerCase(),
  );
  if (exists || !trimmedName) {
    return { saved: false, categories };
  }
  categories.push({ ...category, name: trimmedName });
  localStorage.setItem(CATEGORIES_KEY, JSON.stringify(categories));
  return { saved: true, categories };
}

export function getTransactions(): Transaction[] {
  const parsed = safeParseJson<unknown>(localStorage.getItem(STORAGE_KEY), []);
  if (!Array.isArray(parsed)) return [];
  return parsed.filter(
    (t): t is Transaction =>
      Boolean(t) &&
      typeof t === "object" &&
      typeof (t as Transaction).id === "string" &&
      typeof (t as Transaction).amount === "number" &&
      Number.isFinite((t as Transaction).amount) &&
      typeof (t as Transaction).date === "string",
  );
}

export function saveTransaction(transaction: Transaction): boolean {
  const transactions = getTransactions();
  if (
    transaction.upiFingerprint &&
    transactions.some((t) => t.upiFingerprint === transaction.upiFingerprint)
  ) {
    return false;
  }
  transactions.unshift(transaction);
  localStorage.setItem(STORAGE_KEY, JSON.stringify(transactions));
  emitTransactionsUpdated();
  return true;
}

export function deleteTransaction(id: string): Transaction[] {
  const transactions = getTransactions();
  const filtered = transactions.filter((t) => t.id !== id);
  localStorage.setItem(STORAGE_KEY, JSON.stringify(filtered));
  emitTransactionsUpdated();
  return filtered;
}

export function updateTransaction(id: string, updated: Partial<Transaction>) {
  const transactions = getTransactions();
  const index = transactions.findIndex((t) => t.id === id);
  if (index !== -1) {
    transactions[index] = { ...transactions[index], ...updated };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(transactions));
    emitTransactionsUpdated();
  }
}
