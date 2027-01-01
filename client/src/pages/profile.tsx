import React, { useEffect, useRef, useState } from "react";
import MobileContainer from "@/components/layout/mobile-container";
import BottomNav from "@/components/ui/bottom-nav";
import UserAvatar from "@/components/user-avatar";
import UpiSettingsCard from "@/components/upi-settings-card";
import { clearUserStorage, getProfile, getTransactions, saveProfile } from "@/lib/storage";
import { clearNativeUpiData } from "@/lib/upi-bridge";
import { authFetch, performLogout } from "@/lib/auth";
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
} from "lucide-react";
import { useLocation } from "wouter";
import { toast } from "sonner";

const MAX_RAW_AVATAR_BYTES = 10 * 1024 * 1024; // 10 MB input guard before resize
const ALLOWED_IMAGE_TYPES = new Set(["image/png", "image/jpeg", "image/webp"]);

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
        // Center square crop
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
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const profile = getProfile();
  const [name, setName] = useState(profile?.name || "");
  const [currency, setCurrency] = useState(profile?.currency || "₹");
  const [avatarDataUrl, setAvatarDataUrl] = useState<string | undefined>(profile?.avatarDataUrl);
  const [monthlyBudget, setMonthlyBudget] = useState(
    profile?.monthlyBudget ? String(profile.monthlyBudget) : "",
  );
  const [upiSpendLimit, setUpiSpendLimit] = useState(
    profile?.upiSpendLimit ? String(profile.upiSpendLimit) : "",
  );
  const [upiSpendLimitPeriod, setUpiSpendLimitPeriod] = useState<"weekly" | "monthly">(
    profile?.upiSpendLimitPeriod || "monthly",
  );
  const [notificationsEnabled, setNotificationsEnabled] = useState(
    profile?.notificationsEnabled ?? true,
  );
  const [isDark, setIsDark] = useState(() =>
    document.documentElement.classList.contains("dark"),
  );
  const [accentTheme, setAccentTheme] = useState<AccentThemeId>(() => getAccentTheme());
  const [isSaving, setIsSaving] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [isAuthenticated, setIsAuthenticated] = useState(false);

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

      if (isAuthenticated && trimmedName !== profile?.name) {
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
        name: trimmedName,
        currency,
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
    await clearNativeUpiData();
    clearUserStorage();
    setLocation("/welcome");
  };

  return (
    <>
      <MobileContainer>
        <header className="flex items-center justify-between mb-6 pt-3">
          <button
            type="button"
            onClick={() => setLocation("/")}
            aria-label="Back"
            className="w-10 h-10 rounded-xl bg-card border border-border flex items-center justify-center hover:bg-secondary/70 transition-all active:scale-95 shadow-sm"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <h2 className="text-lg font-bold font-heading">My Profile</h2>
          <div className="w-10" />
        </header>

        <div className="space-y-5 pb-6">
          {/* Avatar + Profile Picture Upload */}
          <div className="flex flex-col items-center py-4">
            <div className="relative mb-3">
              <UserAvatar name={name} avatarDataUrl={avatarDataUrl} size="lg" />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                aria-label="Upload profile picture"
                className="absolute -bottom-1.5 -right-1.5 w-9 h-9 bg-primary text-primary-foreground border-2 border-background rounded-xl flex items-center justify-center shadow-md active:scale-95 transition-transform"
              >
                <Camera className="w-4 h-4" />
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={handleAvatarSelected}
                className="hidden"
              />
            </div>

            <h3 className="text-xl font-bold font-heading">{name.trim() || "User"}</h3>
            <p className="text-xs text-muted-foreground">
              {isAuthenticated ? "Google Connected" : "Local Account"}
            </p>

            <div className="flex items-center gap-2 mt-2.5">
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

          {/* Account Details & Budget Form */}
          <div className="bg-card rounded-[28px] p-6 shadow-sm border border-border/70 space-y-5">
            <div className="space-y-4">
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
                    className="w-full bg-secondary/35 border border-transparent focus:border-primary/30 rounded-2xl p-3.5 pl-11 text-sm font-bold outline-none transition-all"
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
                    className="w-full bg-secondary/35 border border-transparent focus:border-primary/30 rounded-2xl p-3.5 pl-11 text-sm font-bold outline-none transition-all appearance-none"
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
                    className="money w-full bg-secondary/35 border border-transparent focus:border-primary/30 rounded-2xl p-3.5 pl-11 text-sm font-bold outline-none transition-all"
                    placeholder={`e.g. 25000 (${currency})`}
                  />
                </div>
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

          {/* Optional UPI Tracking & Spend Limit Card */}
          <UpiSettingsCard
            currency={currency}
            upiSpendLimit={upiSpendLimit}
            upiSpendLimitPeriod={upiSpendLimitPeriod}
            onUpiSpendLimitChange={setUpiSpendLimit}
            onUpiSpendLimitPeriodChange={setUpiSpendLimitPeriod}
          />

          {/* App Theme Color Picker */}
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

          {/* Toggles & Data Actions */}
          <div className="space-y-2.5">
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
      </MobileContainer>
      <BottomNav />
    </>
  );
}
