import React, { useEffect, useState } from "react";
import MobileContainer from "@/components/layout/mobile-container";
import BottomNav from "@/components/ui/bottom-nav";
import { clearUserStorage, getProfile, getTransactions, saveProfile } from "@/lib/storage";
import { authFetch, performLogout } from "@/lib/auth";
import { exportTransactionsToCsv } from "@/lib/export";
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
} from "lucide-react";
import { useLocation } from "wouter";
import { toast } from "sonner";

export default function Profile() {
  const [, setLocation] = useLocation();
  const profile = getProfile();
  const [name, setName] = useState(profile?.name || "");
  const [currency, setCurrency] = useState(profile?.currency || "₹");
  const [monthlyBudget, setMonthlyBudget] = useState(
    profile?.monthlyBudget ? String(profile.monthlyBudget) : "",
  );
  const [notificationsEnabled, setNotificationsEnabled] = useState(
    profile?.notificationsEnabled ?? true,
  );
  const [isDark, setIsDark] = useState(() =>
    document.documentElement.classList.contains("dark"),
  );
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

  const toggleDarkMode = () => {
    const nextDark = document.documentElement.classList.toggle("dark");
    localStorage.setItem("theme", nextDark ? "dark" : "light");
    const themeMeta = document.querySelector('meta[name="theme-color"]');
    if (themeMeta) {
      themeMeta.setAttribute("content", nextDark ? "#0a0d14" : "#ffffff");
    }
    setIsDark(nextDark);
  };

  const toggleNotifications = () => {
    const next = !notificationsEnabled;
    setNotificationsEnabled(next);
    const current = getProfile();
    if (current) {
      saveProfile({ ...current, notificationsEnabled: next });
    }
    toast.success(next ? "Budget alerts enabled" : "Budget alerts muted");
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

    setIsSaving(true);
    try {
      let syncedRemote = false;

      // Only call backend sync when user is confirmed authenticated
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
        notificationsEnabled,
        monthlyBudget: parsedBudget,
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
    clearUserStorage();
    setLocation("/welcome");
  };

  return (
    <>
      <MobileContainer>
        <header className="flex items-center justify-between mb-8 pt-4">
          <button
            type="button"
            onClick={() => setLocation("/")}
            aria-label="Back"
            className="w-11 h-11 rounded-2xl bg-background border border-border flex items-center justify-center hover:bg-accent transition-all active:scale-95"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <h2 className="text-xl font-bold font-heading">My Profile</h2>
          <div className="w-11" />
        </header>

        <div className="space-y-6 pb-8">
          <div className="flex flex-col items-center py-6">
            <div className="w-24 h-24 rounded-3xl bg-primary/10 flex items-center justify-center border border-primary/20 mb-4 relative">
              <span className="font-bold text-primary text-3xl">
                {name.trim().charAt(0).toUpperCase() || "U"}
              </span>
              <div className="absolute -bottom-2 -right-2 w-8 h-8 bg-background border border-border rounded-xl flex items-center justify-center shadow-sm">
                <User className="w-4 h-4 text-muted-foreground" />
              </div>
            </div>
            <h3 className="text-xl font-bold font-heading">{name.trim() || "User"}</h3>
            <p className="text-sm text-muted-foreground">
              {isAuthenticated ? "Google Connected" : "Local Account"}
            </p>
          </div>

          <div className="bg-background rounded-[32px] p-7 shadow-sm border border-border/50 space-y-6">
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
                    className="w-full bg-secondary/30 border border-transparent focus:border-primary/20 rounded-2xl p-4 pl-11 text-sm font-bold outline-none transition-all"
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
                    className="w-full bg-secondary/30 border border-transparent focus:border-primary/20 rounded-2xl p-4 pl-11 text-sm font-bold outline-none transition-all appearance-none"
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
                    className="w-full bg-secondary/30 border border-transparent focus:border-primary/20 rounded-2xl p-4 pl-11 text-sm font-bold outline-none transition-all"
                    placeholder={`e.g. 25000 (${currency})`}
                  />
                </div>
              </div>
            </div>

            <button
              type="button"
              disabled={isSaving}
              onClick={handleSave}
              className="w-full bg-zinc-950 text-white font-bold py-4 rounded-2xl shadow-xl active:scale-[0.98] transition-all flex items-center justify-center gap-2 disabled:opacity-60"
            >
              <Check className="w-5 h-5" />
              {isSaving ? "Saving..." : "Save Changes"}
            </button>
          </div>

          <div className="space-y-3">
            <button
              type="button"
              onClick={toggleDarkMode}
              className="w-full p-4 rounded-2xl bg-secondary/20 flex items-center justify-between group hover:bg-secondary/40 transition-all"
            >
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-background flex items-center justify-center text-primary/60 shadow-sm group-hover:scale-110 transition-transform">
                  {isDark ? <Sun className="w-5 h-5" /> : <Moon className="w-5 h-5" />}
                </div>
                <span className="text-sm font-bold">Dark Mode</span>
              </div>
              <div
                className={`w-10 h-6 rounded-full relative transition-colors ${
                  isDark ? "bg-primary" : "bg-zinc-300"
                }`}
              >
                <div
                  className={`absolute top-1 w-4 h-4 bg-white rounded-full transition-all ${
                    isDark ? "right-1" : "left-1"
                  }`}
                />
              </div>
            </button>

            <button
              type="button"
              onClick={toggleNotifications}
              className="w-full p-4 rounded-2xl bg-secondary/20 flex items-center justify-between group hover:bg-secondary/40 transition-all"
            >
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-background flex items-center justify-center text-primary/60 shadow-sm group-hover:scale-110 transition-transform">
                  <Bell className="w-5 h-5" />
                </div>
                <span className="text-sm font-bold">Budget Alerts</span>
              </div>
              <div
                className={`w-10 h-6 rounded-full relative transition-colors ${
                  notificationsEnabled ? "bg-emerald-500" : "bg-zinc-300"
                }`}
              >
                <div
                  className={`absolute top-1 w-4 h-4 bg-white rounded-full transition-all ${
                    notificationsEnabled ? "right-1" : "left-1"
                  }`}
                />
              </div>
            </button>

            <button
              type="button"
              disabled={isExporting}
              onClick={handleBackupCsv}
              className="w-full p-4 rounded-2xl bg-secondary/20 flex items-center justify-between group hover:bg-secondary/40 transition-all disabled:opacity-60"
            >
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-background flex items-center justify-center text-primary/60 shadow-sm group-hover:scale-110 transition-transform">
                  <Download className="w-5 h-5" />
                </div>
                <span className="text-sm font-bold">
                  {isExporting ? "Exporting..." : "Export All Data (CSV)"}
                </span>
              </div>
            </button>

            <button
              type="button"
              onClick={handleLogout}
              className="w-full p-4 rounded-2xl bg-rose-500/5 flex items-center justify-between group hover:bg-rose-500/10 transition-all text-rose-500"
            >
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-background flex items-center justify-center text-rose-500/60 shadow-sm group-hover:scale-110 transition-transform">
                  <LogOut className="w-5 h-5" />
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
