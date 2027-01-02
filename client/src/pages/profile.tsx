import React, { useEffect, useRef, useState } from "react";
import { Capacitor } from "@capacitor/core";
import MobileContainer from "@/components/layout/mobile-container";
import BottomNav from "@/components/ui/bottom-nav";
import UserAvatar from "@/components/user-avatar";
import EmailSyncCard from "@/components/email-sync-card";
import UpiSettingsCard from "@/components/upi-settings-card";
import { clearUserStorage, getProfile, getTransactions, saveProfile } from "@/lib/storage";
import { clearNativeUpiData } from "@/lib/upi-bridge";
import { authFetch, getAuthErrorMessage, performLogout, startGoogleSignIn } from "@/lib/auth";
import { unlinkEmailAccount } from "@/lib/email-sync";
import { exportTransactionsToCsv } from "@/lib/export";
import {
  ACCENT_THEMES,
  applyAccentTheme,
  applyThemeMode,
  getAccentTheme,
  type AccentThemeId,
} from "@/lib/theme";
import { cn } from "@/lib/utils";
import {
  ArrowLeft,
  User,
  DollarSign,
  LogOut,
  Check,
  Bell,
  Sun,
  Moon,
  Wallet,
  Download,
  Camera,
  Trash2,
  Palette,
  Mail,
  ExternalLink,
  ShieldCheck,
  Smartphone,
  Loader2,
} from "lucide-react";
import { useLocation, useSearch } from "wouter";
import { toast } from "sonner";

type SettingsTab = "account" | "sync" | "appearance";

const MAX_RAW_AVATAR_BYTES = 10 * 1024 * 1024; // 10 MB input guard before resize
const ALLOWED_IMAGE_TYPES = new Set(["image/png", "image/jpeg", "image/webp"]);

function parseTabParam(search: string): SettingsTab {
  const params = new URLSearchParams(search);
  const raw = params.get("tab");
  if (raw === "sync" || raw === "appearance") return raw;
  return "account";
}

async function resizeImageToAvatarDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Could not read image"));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("Invalid image file"));
      img.onload = () => {
        const size = 200;
        const canvas = document.createElement("canvas");
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          reject(new Error("Canvas unavailable"));
          return;
        }
        const minSide = Math.min(img.width, img.height);
        const sx = (img.width - minSide) / 2;
        const sy = (img.height - minSide) / 2;
        ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, size, size);
        resolve(canvas.toDataURL("image/jpeg", 0.82));
      };
      img.src = reader.result as string;
    };
    reader.readAsDataURL(file);
  });
}

export default function Profile() {
  const [, setLocation] = useLocation();
  const search = useSearch();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const isNative = Capacitor.isNativePlatform();
  const initialProfile = getProfile();

  const [activeTab, setActiveTab] = useState<SettingsTab>(() => parseTabParam(search));
  const [name, setName] = useState(initialProfile?.name || "");
  const [googleEmail, setGoogleEmail] = useState<string | undefined>(initialProfile?.googleEmail);
  const [currency, setCurrency] = useState(initialProfile?.currency || "₹");
  const [avatarDataUrl, setAvatarDataUrl] = useState<string | undefined>(
    initialProfile?.avatarDataUrl,
  );
  const [monthlyBudget, setMonthlyBudget] = useState(
    initialProfile?.monthlyBudget ? String(initialProfile.monthlyBudget) : "",
  );
  const [upiSpendLimit, setUpiSpendLimit] = useState(
    initialProfile?.upiSpendLimit ? String(initialProfile.upiSpendLimit) : "",
  );
  const [upiSpendLimitPeriod, setUpiSpendLimitPeriod] = useState<"weekly" | "monthly">(
    initialProfile?.upiSpendLimitPeriod || "monthly",
  );
  const [notificationsEnabled, setNotificationsEnabled] = useState(
    initialProfile?.notificationsEnabled ?? true,
  );
  const [isDark, setIsDark] = useState(() =>
    document.documentElement.classList.contains("dark"),
  );
  const [accentTheme, setAccentTheme] = useState<AccentThemeId>(() => getAccentTheme());
  const [isSaving, setIsSaving] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [isConnectingGoogle, setIsConnectingGoogle] = useState(false);
  const [isAuthenticated, setIsAuthenticated] = useState(false);

  useEffect(() => {
    setActiveTab(parseTabParam(search));
  }, [search]);

  useEffect(() => {
    let active = true;
    const checkSession = async () => {
      try {
        const res = await authFetch("/api/auth/user");
        if (!res.ok) return;
        const data = await res.json();
        if (active && data?.user) {
          setIsAuthenticated(true);
        }
      } catch {
        // Offline or guest mode
      }
    };
    checkSession();
    return () => {
      active = false;
    };
  }, []);

  const handleTabChange = (nextTab: SettingsTab) => {
    setActiveTab(nextTab);
    window.history.replaceState({}, "", nextTab === "account" ? "/profile" : `/profile?tab=${nextTab}`);
  };

  const handleAvatarSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    if (!ALLOWED_IMAGE_TYPES.has(file.type)) {
      toast.error("Please choose a PNG, JPG, or WebP image");
      return;
    }
    if (file.size > MAX_RAW_AVATAR_BYTES) {
      toast.error("Image must be smaller than 10 MB");
      return;
    }

    try {
      const dataUrl = await resizeImageToAvatarDataUrl(file);
      setAvatarDataUrl(dataUrl);
      const current = getProfile();
      if (current) {
        saveProfile({ ...current, avatarDataUrl: dataUrl });
      }
      toast.success("Profile picture updated (stored locally)");
    } catch {
      toast.error("Could not process that image");
    }
  };

  const handleRemoveAvatar = () => {
    setAvatarDataUrl(undefined);
    const current = getProfile();
    if (current) {
      saveProfile({ ...current, avatarDataUrl: undefined });
    }
    toast.info("Profile picture removed");
  };

  const toggleDarkMode = () => {
    const nextDark = applyThemeMode(!isDark);
    setIsDark(nextDark);
  };

  const handleAccentSelect = (id: AccentThemeId) => {
    const applied = applyAccentTheme(id);
    setAccentTheme(applied);
    toast.success(`Theme set to ${ACCENT_THEMES.find((t) => t.id === applied)?.label || applied}`);
  };

  const toggleNotifications = () => {
    const next = !notificationsEnabled;
    setNotificationsEnabled(next);
    const current = getProfile();
    if (current) {
      saveProfile({ ...current, notificationsEnabled: next });
    }
    toast.success(next ? "Budget & UPI alerts enabled" : "Alerts muted");
  };

  const handleConnectGoogle = async () => {
    setIsConnectingGoogle(true);
    try {
      const result = await startGoogleSignIn();
      if (result.ok) {
        if (result.completed && result.email) {
          setGoogleEmail(result.email);
          toast.success(`Connected ${result.email}`);
        }
        return;
      }
      if (result.cancelled) return;
      toast.error(
        getAuthErrorMessage(result.error ?? null) ||
          result.error ||
          "Could not connect Google account.",
      );
    } finally {
      setIsConnectingGoogle(false);
    }
  };

  const handleSave = async () => {
    const trimmedName = name.trim();
    if (!trimmedName) {
      toast.error("Display name cannot be empty");
      return;
    }

    const parsedBudget = monthlyBudget.trim()
      ? Number.parseFloat(monthlyBudget)
      : undefined;
    if (parsedBudget !== undefined && (!Number.isFinite(parsedBudget) || parsedBudget <= 0)) {
      toast.error("Monthly budget must be greater than 0");
      return;
    }

    const parsedUpiLimit = upiSpendLimit.trim()
      ? Number.parseFloat(upiSpendLimit)
      : undefined;
    if (parsedUpiLimit !== undefined && (!Number.isFinite(parsedUpiLimit) || parsedUpiLimit <= 0)) {
      toast.error("UPI spend limit must be greater than 0");
      return;
    }

    setIsSaving(true);
    try {
      let syncedRemote = false;
      const current = getProfile();

      if (isAuthenticated && trimmedName !== current?.name) {
        try {
          const response = await authFetch("/api/auth/update-profile", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ name: trimmedName }),
          });

          if (response.ok) {
            syncedRemote = true;
          } else if (response.status >= 500) {
            const errorBody = await response.json().catch(() => null);
            toast.error(errorBody?.error || "Failed to sync profile with server");
            return;
          }
        } catch {
          // Offline — fall back cleanly to localStorage save
        }
      }

      saveProfile({
        ...current,
        name: trimmedName,
        currency,
        googleEmail: current?.googleEmail || googleEmail,
        avatarDataUrl,
        notificationsEnabled,
        monthlyBudget: parsedBudget,
        upiSpendLimit: parsedUpiLimit,
        upiSpendLimitPeriod,
      });
      setName(trimmedName);
      toast.success(syncedRemote ? "Profile saved & synced!" : "Profile saved!");
    } finally {
      setIsSaving(false);
    }
  };

  const handleBackupCsv = async () => {
    const allTx = getTransactions();
    if (allTx.length === 0) {
      toast.info("No transactions to export yet");
      return;
    }

    setIsExporting(true);
    try {
      const result = await exportTransactionsToCsv(allTx, "All_Time_Backup");
      toast.success(
        result === "shared"
          ? "Backup CSV ready — choose Save to Files or Share"
          : "Backup CSV downloaded",
      );
    } catch (err) {
      console.error("[Backup CSV] Error:", err);
      toast.error("Failed to export backup CSV");
    } finally {
      setIsExporting(false);
    }
  };

  const handleLogout = async () => {
    await performLogout();
    await unlinkEmailAccount();
    await clearNativeUpiData();
    clearUserStorage();
    setLocation("/welcome");
  };

  const accountSubtitle =
    googleEmail || (isAuthenticated ? "Google Connected" : "Local Account");

  return (
    <>
      <MobileContainer>
        <header className="flex items-center justify-between mb-4 pt-3">
          <button
            type="button"
            onClick={() => setLocation("/")}
            aria-label="Back"
            className="w-10 h-10 rounded-xl bg-card border border-border flex items-center justify-center hover:bg-secondary/70 transition-all active:scale-95 shadow-sm"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <h2 className="text-lg font-bold font-heading">Settings</h2>
          <div className="w-10" />
        </header>

        <div className="space-y-4 pb-6">
          {/* Compact Horizontal Profile Card */}
          <div className="bg-card rounded-[24px] p-4 border border-border/70 shadow-sm flex items-center gap-3.5">
            <div className="relative shrink-0">
              <UserAvatar
                name={name}
                avatarDataUrl={avatarDataUrl}
                size="sm"
                className="w-14 h-14 rounded-2xl"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                aria-label="Upload profile picture"
                className="absolute -bottom-1 -right-1 w-7 h-7 bg-primary text-primary-foreground border-2 border-background rounded-lg flex items-center justify-center shadow-sm active:scale-95 transition-transform"
              >
                <Camera className="w-3.5 h-3.5" />
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={handleAvatarSelected}
                className="hidden"
              />
            </div>

            <div className="min-w-0 flex-1">
              <h3 className="text-base font-bold font-heading truncate leading-tight">
                {name.trim() || "User"}
              </h3>
              <p className="text-[11px] text-muted-foreground truncate mt-0.5">{accountSubtitle}</p>
              <div className="flex items-center gap-2 mt-1.5">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="text-[11px] font-semibold text-primary hover:underline"
                >
                  {avatarDataUrl ? "Change Photo" : "Add Photo"}
                </button>
                {avatarDataUrl && (
                  <>
                    <span className="text-muted-foreground text-[10px]">·</span>
                    <button
                      type="button"
                      onClick={handleRemoveAvatar}
                      className="text-[11px] font-semibold text-rose-500 hover:underline inline-flex items-center gap-1"
                    >
                      <Trash2 className="w-3 h-3" />
                      Remove
                    </button>
                  </>
                )}
              </div>
            </div>
          </div>

          {/* 3-Tab Segmented Bar */}
          <div
            role="tablist"
            aria-label="Settings sections"
            className="grid grid-cols-3 gap-1 bg-secondary/60 p-1 rounded-2xl border border-border/60"
          >
            {(
              [
                { id: "account", label: "Account", icon: <User className="w-3.5 h-3.5" /> },
                { id: "sync", label: "Sync & UPI", icon: <Smartphone className="w-3.5 h-3.5" /> },
                { id: "appearance", label: "Appearance", icon: <Palette className="w-3.5 h-3.5" /> },
              ] as const
            ).map((tab) => {
              const selected = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  id={`tab-${tab.id}`}
                  role="tab"
                  type="button"
                  aria-selected={selected}
                  aria-controls={`panel-${tab.id}`}
                  onClick={() => handleTabChange(tab.id)}
                  className={cn(
                    "py-2 px-1.5 rounded-xl text-[10.5px] font-bold flex items-center justify-center gap-1 transition-all whitespace-nowrap",
                    selected
                      ? "bg-card text-foreground shadow-sm"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  <span className="shrink-0">{tab.icon}</span>
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>

          {/* ACCOUNT TAB */}
          {activeTab === "account" && (
            <div id="panel-account" role="tabpanel" aria-labelledby="tab-account" className="space-y-4">
              <div className="bg-card rounded-[28px] p-5 shadow-sm border border-border/70 space-y-4">
                <div className="space-y-1.5">
                  <label
                    htmlFor="profile-name"
                    className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider ml-1"
                  >
                    Display Name
                  </label>
                  <div className="relative">
                    <User className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground/50 pointer-events-none" />
                    <input
                      id="profile-name"
                      type="text"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      maxLength={80}
                      className="w-full bg-secondary/35 border border-transparent focus:border-primary/30 rounded-2xl p-3 pl-11 text-sm font-bold outline-none transition-all"
                      placeholder="Your Name"
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="profile-currency"
                    className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider ml-1"
                  >
                    Currency Symbol
                  </label>
                  <div className="relative">
                    <DollarSign className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground/50 pointer-events-none" />
                    <select
                      id="profile-currency"
                      value={currency}
                      onChange={(e) => setCurrency(e.target.value)}
                      className="w-full bg-secondary/35 border border-transparent focus:border-primary/30 rounded-2xl p-3 pl-11 text-sm font-bold outline-none transition-all appearance-none"
                    >
                      <option value="₹">₹ (Indian Rupee)</option>
                      <option value="$">$ (US Dollar)</option>
                      <option value="€">€ (Euro)</option>
                      <option value="£">£ (Pound)</option>
                    </select>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="profile-budget"
                    className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider ml-1"
                  >
                    Monthly Budget (Optional)
                  </label>
                  <div className="relative">
                    <Wallet className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground/50 pointer-events-none" />
                    <input
                      id="profile-budget"
                      type="number"
                      min="1"
                      step="any"
                      inputMode="decimal"
                      value={monthlyBudget}
                      onChange={(e) => setMonthlyBudget(e.target.value)}
                      className="money w-full bg-secondary/35 border border-transparent focus:border-primary/30 rounded-2xl p-3 pl-11 text-sm font-bold outline-none transition-all"
                      placeholder={`e.g. 25000 (${currency})`}
                    />
                  </div>
                </div>

                {/* Moved UPI Spend Limit */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <label
                      htmlFor="profile-upi-limit"
                      className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider ml-1"
                    >
                      UPI Spend Limit (Optional)
                    </label>
                    <div className="flex bg-secondary/60 p-0.5 rounded-lg border border-border/50">
                      {(["weekly", "monthly"] as const).map((period) => (
                        <button
                          key={period}
                          type="button"
                          onClick={() => setUpiSpendLimitPeriod(period)}
                          className={cn(
                            "px-2.5 py-0.5 rounded-md text-[10px] font-bold capitalize transition-all",
                            upiSpendLimitPeriod === period
                              ? "bg-primary text-primary-foreground shadow-sm"
                              : "text-muted-foreground hover:text-foreground",
                          )}
                        >
                          {period}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="relative">
                    <Wallet className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground/50 pointer-events-none" />
                    <input
                      id="profile-upi-limit"
                      type="number"
                      min="1"
                      step="any"
                      inputMode="decimal"
                      value={upiSpendLimit}
                      onChange={(e) => setUpiSpendLimit(e.target.value)}
                      className="money w-full bg-secondary/35 border border-transparent focus:border-primary/30 rounded-2xl p-3 pl-11 text-sm font-bold outline-none transition-all"
                      placeholder={`e.g. ${upiSpendLimitPeriod === "weekly" ? "3000" : "15000"} (${currency})`}
                    />
                  </div>
                </div>

                <button
                  type="button"
                  disabled={isSaving}
                  onClick={handleSave}
                  className="w-full bg-primary text-primary-foreground font-bold py-3.5 rounded-2xl shadow-lg shadow-primary/20 active:scale-[0.98] transition-all flex items-center justify-center gap-2 disabled:opacity-60"
                >
                  <Check className="w-4 h-4" />
                  {isSaving ? "Saving..." : "Save Changes"}
                </button>
              </div>

              {isNative && !googleEmail && (
                <button
                  type="button"
                  disabled={isConnectingGoogle}
                  onClick={handleConnectGoogle}
                  className="w-full p-4 rounded-2xl bg-card border border-border/70 flex items-center justify-between hover:bg-secondary/40 transition-all shadow-sm disabled:opacity-60"
                >
                  <div className="flex items-center gap-3">
                    <div className="w-9 h-9 rounded-xl bg-secondary/70 flex items-center justify-center text-primary">
                      {isConnectingGoogle ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <Mail className="w-4 h-4" />
                      )}
                    </div>
                    <div className="text-left">
                      <p className="text-sm font-bold leading-tight">Connect Google Account</p>
                      <p className="text-[10px] text-muted-foreground">
                        Pick your Google email natively on-device
                      </p>
                    </div>
                  </div>
                </button>
              )}

              <div className="space-y-2.5">
                <button
                  type="button"
                  disabled={isExporting}
                  onClick={handleBackupCsv}
                  className="w-full p-4 rounded-2xl bg-card border border-border/70 flex items-center justify-between hover:bg-secondary/40 transition-all shadow-sm disabled:opacity-60"
                >
                  <div className="flex items-center gap-3">
                    <div className="w-9 h-9 rounded-xl bg-secondary/70 flex items-center justify-center text-primary">
                      <Download className="w-4 h-4" />
                    </div>
                    <span className="text-sm font-bold">
                      {isExporting ? "Exporting..." : "Export All Data (CSV)"}
                    </span>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={handleLogout}
                  className="w-full p-4 rounded-2xl bg-rose-500/8 border border-rose-500/20 flex items-center justify-between hover:bg-rose-500/15 transition-all text-rose-500"
                >
                  <div className="flex items-center gap-3">
                    <div className="w-9 h-9 rounded-xl bg-background/80 flex items-center justify-center text-rose-500">
                      <LogOut className="w-4 h-4" />
                    </div>
                    <span className="text-sm font-bold">Log Out</span>
                  </div>
                </button>
              </div>
            </div>
          )}

          {/* SYNC & UPI TAB */}
          {activeTab === "sync" && (
            <div id="panel-sync" role="tabpanel" aria-labelledby="tab-sync" className="space-y-4">
              <EmailSyncCard />
              <UpiSettingsCard />
            </div>
          )}

          {/* APPEARANCE TAB */}
          {activeTab === "appearance" && (
            <div
              id="panel-appearance"
              role="tabpanel"
              aria-labelledby="tab-appearance"
              className="space-y-3"
            >
              <div className="bg-card rounded-[28px] p-5 shadow-sm border border-border/70 space-y-3">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-primary/12 text-primary flex items-center justify-center">
                    <Palette className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="text-sm font-bold font-heading leading-tight">App Theme</h3>
                    <p className="text-[11px] text-muted-foreground">Choose your accent colour</p>
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-2 pt-1">
                  {ACCENT_THEMES.map((theme) => {
                    const selected = accentTheme === theme.id;
                    const swatch = isDark ? theme.swatchDark : theme.swatchLight;
                    return (
                      <button
                        key={theme.id}
                        type="button"
                        aria-pressed={selected}
                        aria-label={`${theme.label} theme`}
                        onClick={() => handleAccentSelect(theme.id)}
                        className={cn(
                          "flex items-center gap-2 px-3 py-2.5 rounded-xl border transition-all active:scale-95",
                          selected
                            ? "border-primary bg-accent/60 text-foreground font-bold shadow-sm"
                            : "border-border/60 bg-secondary/35 text-muted-foreground font-medium hover:text-foreground",
                        )}
                      >
                        <span
                          className="w-4 h-4 rounded-full shrink-0 flex items-center justify-center ring-2 ring-background shadow-sm"
                          style={{ backgroundColor: swatch }}
                        >
                          {selected && <Check className="w-2.5 h-2.5 text-white" strokeWidth={3} />}
                        </span>
                        <span className="text-xs truncate">{theme.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <button
                type="button"
                onClick={toggleDarkMode}
                className="w-full p-4 rounded-2xl bg-card border border-border/70 flex items-center justify-between hover:bg-secondary/40 transition-all shadow-sm"
              >
                <div className="flex items-center gap-3">
                  <div className="w-9 h-9 rounded-xl bg-secondary/70 flex items-center justify-center text-primary">
                    {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
                  </div>
                  <span className="text-sm font-bold">Dark Mode</span>
                </div>
                <div
                  className={cn(
                    "w-10 h-6 rounded-full relative transition-colors",
                    isDark ? "bg-primary" : "bg-zinc-300 dark:bg-zinc-700",
                  )}
                >
                  <div
                    className={cn(
                      "absolute top-1 w-4 h-4 bg-white rounded-full transition-all shadow-sm",
                      isDark ? "right-1" : "left-1",
                    )}
                  />
                </div>
              </button>

              <button
                type="button"
                onClick={toggleNotifications}
                className="w-full p-4 rounded-2xl bg-card border border-border/70 flex items-center justify-between hover:bg-secondary/40 transition-all shadow-sm"
              >
                <div className="flex items-center gap-3">
                  <div className="w-9 h-9 rounded-xl bg-secondary/70 flex items-center justify-center text-primary">
                    <Bell className="w-4 h-4" />
                  </div>
                  <span className="text-sm font-bold">Budget &amp; UPI Alerts</span>
                </div>
                <div
                  className={cn(
                    "w-10 h-6 rounded-full relative transition-colors",
                    notificationsEnabled ? "bg-primary" : "bg-zinc-300 dark:bg-zinc-700",
                  )}
                >
                  <div
                    className={cn(
                      "absolute top-1 w-4 h-4 bg-white rounded-full transition-all shadow-sm",
                      notificationsEnabled ? "right-1" : "left-1",
                    )}
                  />
                </div>
              </button>

              <a
                href="/privacy-policy.html"
                target="_blank"
                rel="noopener noreferrer"
                className="w-full p-4 rounded-2xl bg-card border border-border/70 flex items-center justify-between hover:bg-secondary/40 transition-all shadow-sm"
              >
                <div className="flex items-center gap-3">
                  <div className="w-9 h-9 rounded-xl bg-secondary/70 flex items-center justify-center text-primary">
                    <ShieldCheck className="w-4 h-4" />
                  </div>
                  <span className="text-sm font-bold">Privacy Policy (v2.4.4)</span>
                </div>
                <ExternalLink className="w-4 h-4 text-muted-foreground" />
              </a>
            </div>
          )}
        </div>
      </MobileContainer>
      <BottomNav />
    </>
  );
}
