import { Transaction, CATEGORIES } from "./mock-data";

const STORAGE_KEY = "expense_tracker_transactions";
const PROFILE_KEY = "expense_tracker_profile";
const CATEGORIES_KEY = "expense_tracker_categories";

export interface Category {
  id: string;
  name: string;
  icon: string;
  color: string;
}

export interface UserProfile {
  name: string;
  currency: string;
  notificationsEnabled?: boolean;
  monthlyBudget?: number;
}

function safeParseJson<T>(raw: string | null, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function getProfile(): UserProfile | null {
  const parsed = safeParseJson<UserProfile | null>(localStorage.getItem(PROFILE_KEY), null);
  if (!parsed || typeof parsed.name !== "string") return null;
  return {
    name: parsed.name,
    currency: parsed.currency || "₹",
    notificationsEnabled: parsed.notificationsEnabled ?? true,
    monthlyBudget:
      typeof parsed.monthlyBudget === "number" && parsed.monthlyBudget > 0
        ? parsed.monthlyBudget
        : undefined,
  };
}

export function saveProfile(profile: UserProfile) {
  localStorage.setItem(PROFILE_KEY, JSON.stringify(profile));
}

export function clearUserStorage() {
  localStorage.removeItem(PROFILE_KEY);
  localStorage.removeItem(STORAGE_KEY);
  localStorage.removeItem(CATEGORIES_KEY);
}

export function getCustomCategories(): Category[] {
  const parsed = safeParseJson<unknown>(localStorage.getItem(CATEGORIES_KEY), null);
  if (Array.isArray(parsed) && parsed.length > 0) {
    return parsed as Category[];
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

export function saveTransaction(transaction: Transaction) {
  const transactions = getTransactions();
  transactions.unshift(transaction);
  localStorage.setItem(STORAGE_KEY, JSON.stringify(transactions));
}

export function deleteTransaction(id: string): Transaction[] {
  const transactions = getTransactions();
  const filtered = transactions.filter((t) => t.id !== id);
  localStorage.setItem(STORAGE_KEY, JSON.stringify(filtered));
  return filtered;
}

export function updateTransaction(id: string, updated: Partial<Transaction>) {
  const transactions = getTransactions();
  const index = transactions.findIndex((t) => t.id === id);
  if (index !== -1) {
    transactions[index] = { ...transactions[index], ...updated };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(transactions));
  }
}
