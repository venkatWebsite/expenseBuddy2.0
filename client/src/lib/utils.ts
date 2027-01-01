import { Capacitor } from "@capacitor/core";
import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

const DEFAULT_REMOTE_API_URL = "https://expensebuddy-api.onrender.com";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/**
 * Resolve API base URL for split frontend/backend and Capacitor native deployments.
 * Uses VITE_API_BASE_URL when configured, falls back to the Render API on native
 * builds (where window.location is https://localhost), and uses same-origin on web.
 */
export function getApiBaseUrl(): string {
  const configured = import.meta.env.VITE_API_BASE_URL as string | undefined;
  if (configured) return configured.replace(/\/+$/, "");
  if (Capacitor.isNativePlatform()) return DEFAULT_REMOTE_API_URL;
  return "";
}

export function getGoogleAuthUrl(): string {
  const base = getApiBaseUrl();
  if (base) return `${base}/auth/google`;
  return import.meta.env.DEV
    ? "/api/auth/google"
    : `${DEFAULT_REMOTE_API_URL}/auth/google`;
}

/**
 * Parse a "YYYY-MM" key into a local Date on the 1st of that month
 * (avoids UTC-midnight shifting to the previous month in negative offsets).
 */
export function parseMonthKey(monthKey: string): Date {
  const [year, month] = monthKey.split("-").map(Number);
  if (!year || !month) return new Date();
  return new Date(year, month - 1, 1);
}

/**
 * Convert a "YYYY-MM-DD" input value into an ISO string anchored at local noon
 * so formatting it in any timezone stays on the exact selected calendar date.
 */
export function toLocalNoonISO(dateStr: string): string {
  const [year, month, day] = dateStr.split("-").map(Number);
  if (!year || !month || !day) return new Date().toISOString();
  return new Date(year, month - 1, day, 12, 0, 0, 0).toISOString();
}

/**
 * Format a Date as "YYYY-MM-DD" using local calendar fields (not UTC).
 */
export function toLocalDateInputValue(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function formatCurrency(
  amount: number,
  currency = "₹",
  options?: { showDecimals?: boolean },
): string {
  const locale = currency === "₹" ? "en-IN" : undefined;
  const formatted = Math.abs(amount).toLocaleString(locale, {
    minimumFractionDigits: options?.showDecimals ? 2 : 0,
    maximumFractionDigits: 2,
  });
  return `${amount < 0 ? "-" : ""}${currency}${formatted}`;
}

/**
 * Escape a CSV cell according to RFC 4180 and neutralize spreadsheet formula injection.
 */
export function escapeCsvCell(value: string | number): string {
  let str = String(value ?? "");
  if (typeof value === "string" && /^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function generateId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}
