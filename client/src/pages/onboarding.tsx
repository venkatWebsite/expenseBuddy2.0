import React, { useState, useEffect } from "react";
import { Capacitor } from "@capacitor/core";
import { motion } from "framer-motion";
import {
  AlertCircle,
  ArrowRight,
  BarChart3,
  FileDown,
  Loader2,
  ShieldCheck,
  User,
} from "lucide-react";
import { useLocation } from "wouter";
import { toast } from "sonner";

import MobileContainer from "@/components/layout/mobile-container";
import { getProfile, saveProfile } from "@/lib/storage";
import {
  authFetch,
  getAuthErrorMessage,
  startGoogleSignIn,
} from "@/lib/auth";

export default function Onboarding() {
  const [name, setName] = useState("");
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [, setLocation] = useLocation();

  const handleStart = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) return;

    saveProfile({ name: trimmed, currency: "₹", notificationsEnabled: true });
    setLocation("/");
  };

  const handleGoogleSignIn = async () => {
    setAuthError(null);
    setIsSigningIn(true);
    try {
      const result = await startGoogleSignIn();
      if (result.ok) {
        if (result.completed) {
          toast.success(result.email ? `Signed in as ${result.email}` : "Signed in with Google!");
          setLocation("/");
        }
        return;
      }
      if (result.cancelled) {
        return;
      }
      const msg =
        getAuthErrorMessage(result.error ?? null) ||
        result.error ||
        "Google Sign-In is currently unavailable. Please continue below with your name.";
      setAuthError(msg);
      toast.info("Continue locally — cloud sign-in is offline right now.");
    } catch {
      const msg =
        "Could not reach Google Sign-In. Continue below with your name — all expenses stay safely on your device.";
      setAuthError(msg);
      toast.error(msg);
    } finally {
      window.setTimeout(() => setIsSigningIn(false), 600);
    }
  };

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const errorCode = params.get("auth_error");
    if (errorCode) {
      const message = getAuthErrorMessage(errorCode);
      if (message) {
        setAuthError(message);
        toast.error(message);
      }
      window.history.replaceState({}, "", "/welcome");
    }

    const checkAuth = async () => {
      try {
        const res = await authFetch("/api/auth/user");
        if (!res.ok) return;
        const data = await res.json();

        if (data?.user) {
          const existing = getProfile();
          try {
            const sync = await authFetch("/api/auth/sync-profile", {
              method: "POST",
            });
            if (sync.ok) {
              const syncData = await sync.json();
              if (syncData?.profile) {
                saveProfile({
                  ...existing,
                  name: syncData.profile.name,
                  currency: existing?.currency || syncData.profile.currency || "₹",
                  notificationsEnabled: existing?.notificationsEnabled ?? true,
                });
                setLocation("/");
                return;
              }
            }
          } catch {
            // Fall through to profile data from /api/auth/user
          }
          const displayName =
            data.user.displayName || data.user.username || "User";
          saveProfile({
            ...existing,
            name: displayName,
            currency: existing?.currency || "₹",
            notificationsEnabled: existing?.notificationsEnabled ?? true,
          });
          setLocation("/");
        }
      } catch {
        // not authenticated → stay on onboarding
      }
    };

    checkAuth();
  }, [setLocation]);

  return (
    <MobileContainer
      withPadding={false}
      className="onboarding-hero relative overflow-hidden min-h-[100dvh]"
    >
      <motion.div
        initial={{ opacity: 0, y: 18 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.45, ease: "easeOut" }}
        className="relative z-10 min-h-[100dvh] flex flex-col justify-between px-7 pt-[calc(2.5rem+env(safe-area-inset-top))] pb-[calc(2.5rem+env(safe-area-inset-bottom))] text-white"
      >
        {/* Top Brand Identity */}
        <div className="pt-4 flex flex-col items-center text-center">
          <div className="w-20 h-20 rounded-[24px] bg-white/10 border border-white/15 backdrop-blur-md flex items-center justify-center shadow-2xl mb-6 overflow-hidden">
            <img
              src="/exBuddy_logo.png"
              alt="Expense Buddy Logo"
              className="w-16 h-16 object-contain"
            />
          </div>

          <h1 className="text-4xl font-extrabold tracking-tight leading-tight">
            Expense Buddy
          </h1>
          <p className="text-emerald-100/75 text-sm mt-2.5 max-w-[260px] leading-relaxed">
            Smart personal finance tracking that stays fast, simple, and completely private.
          </p>
        </div>

        {/* Form Surface */}
        <div className="space-y-5 my-8">
          {authError && (
            <div
              role="alert"
              className="bg-amber-400/15 border border-amber-300/30 rounded-2xl px-4 py-3 flex items-start gap-2.5 text-xs text-amber-50 leading-relaxed"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-amber-300" />
              <span>{authError}</span>
            </div>
          )}

          <form onSubmit={handleStart} className="space-y-3.5">
            <div className="space-y-1.5">
              <label
                htmlFor="onboarding-name"
                className="text-xs font-semibold text-emerald-100/75 uppercase tracking-wider ml-1"
              >
                Your Name
              </label>
              <div className="relative">
                <User className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-emerald-200/50 pointer-events-none" />
                <input
                  id="onboarding-name"
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Enter your name to begin"
                  maxLength={80}
                  className="w-full bg-white/[0.08] border border-white/15 rounded-2xl py-3.5 pl-11 pr-4 text-sm font-medium text-white placeholder:text-white/35 focus:outline-none focus:ring-2 focus:ring-emerald-400/50 focus:border-emerald-400/60 transition-all"
                  required
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={!name.trim()}
              className="w-full bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold py-3.5 rounded-2xl flex items-center justify-center gap-2 shadow-lg shadow-emerald-950/40 active:scale-[0.98] transition-all disabled:opacity-45 disabled:cursor-not-allowed text-sm"
            >
              Get Started
              <ArrowRight className="w-4 h-4" />
            </button>

            <div className="flex items-center gap-3 py-1">
              <div className="h-px flex-1 bg-white/15" />
              <span className="text-[11px] font-medium text-white/45 uppercase tracking-wider">
                or
              </span>
              <div className="h-px flex-1 bg-white/15" />
            </div>

            <button
              type="button"
              disabled={isSigningIn}
              onClick={handleGoogleSignIn}
              className="w-full bg-white/95 hover:bg-white text-slate-900 font-semibold py-3.5 rounded-2xl flex items-center justify-center gap-2.5 shadow-md active:scale-[0.98] transition-all disabled:opacity-70 text-sm"
            >
              {isSigningIn ? (
                <Loader2 className="w-4 h-4 animate-spin text-slate-700" />
              ) : (
                <svg className="w-4 h-4" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                    fill="#4285F4"
                  />
                  <path
                    d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                    fill="#34A853"
                  />
                  <path
                    d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
                    fill="#FBBC05"
                  />
                  <path
                    d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
                    fill="#EA4335"
                  />
                </svg>
              )}
              {isSigningIn
                ? Capacitor.isNativePlatform()
                  ? "Opening Google..."
                  : "Checking server..."
                : "Sign in with Google"}
            </button>
          </form>
        </div>

        {/* Minimal Trust Footer */}
        <div className="space-y-3">
          <div className="grid grid-cols-3 gap-2 text-center">
            <div className="py-2.5 px-2 rounded-xl bg-white/[0.05] border border-white/10">
              <ShieldCheck className="w-4 h-4 text-emerald-400 mx-auto mb-1" />
              <p className="text-[10px] font-medium text-white/75">Local-First</p>
            </div>
            <div className="py-2.5 px-2 rounded-xl bg-white/[0.05] border border-white/10">
              <BarChart3 className="w-4 h-4 text-emerald-400 mx-auto mb-1" />
              <p className="text-[10px] font-medium text-white/75">Smart Stats</p>
            </div>
            <div className="py-2.5 px-2 rounded-xl bg-white/[0.05] border border-white/10">
              <FileDown className="w-4 h-4 text-emerald-400 mx-auto mb-1" />
              <p className="text-[10px] font-medium text-white/75">CSV &amp; PDF</p>
            </div>
          </div>
          <p className="text-[11px] text-white/45 text-center">
            No ads. No bank logins. Your data stays on your device.
          </p>
        </div>
      </motion.div>
    </MobileContainer>
  );
}
