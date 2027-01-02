import { Capacitor } from "@capacitor/core";
import { Browser } from "@capacitor/browser";
import { getApiBaseUrl, getGoogleAuthUrl } from "./utils";
import { getProfile, saveProfile } from "./storage";
import { pickNativeGoogleAccount } from "./upi-bridge";

const AUTH_TOKEN_KEY = "expense_tracker_auth_token";
export const ANDROID_AUTH_CALLBACK_PREFIX = "com.expense_buddy.app://auth/callback";

export function getAuthToken(): string | null {
  try {
    return localStorage.getItem(AUTH_TOKEN_KEY);
  } catch {
    return null;
  }
}

export function saveAuthToken(token: string) {
  try {
    localStorage.setItem(AUTH_TOKEN_KEY, token);
  } catch {
    // ignore storage quota errors
  }
}

export function clearAuthToken() {
  try {
    localStorage.removeItem(AUTH_TOKEN_KEY);
  } catch {
    // ignore storage errors
  }
}

export function authFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const token = getAuthToken();
  const headers = new Headers(init.headers);
  if (token && !headers.has("Authorization")) {
    headers.set("Authorization", `Bearer ${token}`);
  }
  const url = path.startsWith("http") ? path : `${getApiBaseUrl()}${path}`;
  return fetch(url, {
    ...init,
    headers,
    credentials: "include",
  });
}

export function getAuthErrorMessage(code: string | null): string | null {
  switch (code) {
    case "google_picker_failed":
      return "Could not open the Android Google account picker. Continue below with your name.";
    case "service_unavailable":
      return "Cloud Sign-In is temporarily unavailable (backend server offline). Continue below with your name — all expenses stay safely on your device.";
    case "oauth_not_configured":
      return "Google Sign-In is not configured on the server yet. You can continue with your name below.";
    case "invalid_state":
      return "Sign-in session expired. Please try signing in again.";
    case "oauth_failed":
    case "session_failed":
      return "Google Sign-In could not be completed. Please try again.";
    case "exchange_failed":
      return "Could not finish signing in on this device. Please try again.";
    default:
      return null;
  }
}

export async function checkAuthServiceAvailability(
  timeoutMs = 5000,
): Promise<
  { available: true } | { available: false; reason: "service_unavailable" | "oauth_not_configured" }
> {
  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${getApiBaseUrl()}/api/health`, {
      method: "GET",
      signal: controller.signal,
    });
    if (!res.ok) {
      return { available: false, reason: "service_unavailable" };
    }
    const contentType = res.headers.get("content-type") || "";
    if (!contentType.includes("application/json")) {
      return { available: false, reason: "service_unavailable" };
    }
    const data = await res.json();
    if (!data?.ok) {
      return { available: false, reason: "service_unavailable" };
    }
    if (data.oauthConfigured === false) {
      return { available: false, reason: "oauth_not_configured" };
    }
    return { available: true };
  } catch {
    return { available: false, reason: "service_unavailable" };
  } finally {
    window.clearTimeout(timeoutId);
  }
}

export async function startGoogleSignIn(): Promise<
  | { ok: true; completed: boolean; email?: string; displayName?: string }
  | { ok: false; cancelled?: boolean; error?: string }
> {
  if (Capacitor.isNativePlatform()) {
    const hasCustomBackend = Boolean(import.meta.env.VITE_API_BASE_URL);
    if (hasCustomBackend) {
      const health = await checkAuthServiceAvailability(2500);
      if (health.available) {
        const baseAuthUrl = getGoogleAuthUrl();
        const sep = baseAuthUrl.includes("?") ? "&" : "?";
        const nativeUrl = `${baseAuthUrl}${sep}platform=android`;
        await Browser.open({ url: nativeUrl, presentationStyle: "popover" });
        return { ok: true, completed: false };
      }
    }

    const picked = await pickNativeGoogleAccount();
    if (picked.ok && picked.email) {
      const existing = getProfile();
      const displayName = existing?.name?.trim() || picked.displayName || "User";
      saveProfile({
        ...existing,
        name: displayName,
        googleEmail: picked.email,
        currency: existing?.currency || "₹",
        notificationsEnabled: existing?.notificationsEnabled ?? true,
      });
      return { ok: true, completed: true, email: picked.email, displayName };
    }
    if (picked.cancelled) {
      return { ok: false, cancelled: true };
    }
    return { ok: false, error: picked.error || "google_picker_failed" };
  }

  const health = await checkAuthServiceAvailability();
  if (!health.available) {
    return { ok: false, error: health.reason };
  }

  window.location.href = getGoogleAuthUrl();
  return { ok: true, completed: false };
}

export async function handleAndroidAuthCallback(
  callbackUrl: string,
): Promise<{ ok: boolean; error?: string }> {
  if (!callbackUrl.startsWith(ANDROID_AUTH_CALLBACK_PREFIX)) {
    return { ok: false };
  }

  try {
    await Browser.close();
  } catch {
    // Browser may already be closed
  }

  let parsed: URL;
  try {
    parsed = new URL(callbackUrl);
  } catch {
    return { ok: false, error: "oauth_failed" };
  }

  const errorParam = parsed.searchParams.get("error");
  if (errorParam) {
    return { ok: false, error: errorParam };
  }

  const code = parsed.searchParams.get("code");
  if (!code) {
    return { ok: false, error: "oauth_failed" };
  }

  try {
    const res = await fetch(`${getApiBaseUrl()}/api/auth/mobile/exchange`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code }),
    });

    if (!res.ok) {
      return { ok: false, error: "exchange_failed" };
    }

    const data = await res.json();
    if (!data?.token) {
      return { ok: false, error: "exchange_failed" };
    }

    saveAuthToken(data.token);
    const existing = getProfile();
    const displayName =
      data.profile?.name || data.user?.displayName || data.user?.username || "User";

    saveProfile({
      ...existing,
      name: displayName,
      currency: existing?.currency || data.profile?.currency || "₹",
      notificationsEnabled: existing?.notificationsEnabled ?? true,
    });

    return { ok: true };
  } catch {
    return { ok: false, error: "exchange_failed" };
  }
}

export async function performLogout(): Promise<void> {
  try {
    await authFetch("/api/auth/logout", { method: "POST" });
  } catch {
    // Ignore network errors when clearing local session
  } finally {
    clearAuthToken();
  }
}
