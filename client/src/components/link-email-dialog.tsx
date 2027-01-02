import React, { useEffect, useState } from "react";
import { Capacitor } from "@capacitor/core";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  AlertTriangle,
  BellRing,
  Check,
  Copy,
  Loader2,
  Lock,
  Mail,
  ShieldCheck,
} from "lucide-react";
import { connectGmailWithSso, type EmailSyncStatus } from "@/lib/email-sync";
import { getNativeUpiStatus } from "@/lib/upi-bridge";

interface LinkEmailDialogProps {
  open: boolean;
  initialEmail?: string;
  initialHost?: string;
  initialProvider?: string;
  onClose: () => void;
  onLinked: (status: EmailSyncStatus, totalMessages?: number) => void;
  onUsePushAlerts?: () => void;
}

function GoogleIcon({ className = "w-4 h-4" }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z"
      />
      <path
        fill="#FBBC05"
        d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09z"
      />
      <path
        fill="#EA4335"
        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"
      />
    </svg>
  );
}

export default function LinkEmailDialog({
  open,
  onClose,
  onLinked,
  onUsePushAlerts,
}: LinkEmailDialogProps) {
  const isNative = Capacitor.isNativePlatform();
  const [isConnecting, setIsConnecting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [signingSha1, setSigningSha1] = useState<string | null>(null);
  const [copiedSha1, setCopiedSha1] = useState(false);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setErrorCode(null);
    setIsConnecting(false);
    setCopiedSha1(false);
    if (!isNative) {
      setSigningSha1(null);
      return;
    }
    let active = true;
    getNativeUpiStatus()
      .then((status) => {
        if (active && status.signingSha1) {
          setSigningSha1(status.signingSha1);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [open, isNative]);

  const handleCopySha1 = async () => {
    if (!signingSha1) return;
    try {
      await navigator.clipboard.writeText(signingSha1);
      setCopiedSha1(true);
      window.setTimeout(() => setCopiedSha1(false), 2000);
    } catch {
      setCopiedSha1(false);
    }
  };

  const handleGoogleSso = async () => {
    setError(null);
    setErrorCode(null);
    if (!isNative) {
      setError(
        "Passwordless Google Gmail SSO runs natively on the Android app via Google Play Services. No password is ever requested.",
      );
      return;
    }

    setIsConnecting(true);
    try {
      const result = await connectGmailWithSso();
      if (result.signingSha1) {
        setSigningSha1(result.signingSha1);
      }
      if (result.cancelled) {
        setErrorCode(null);
        setError(
          "Google authorization was cancelled. Tap Continue with Google to try again.",
        );
        return;
      }
      if (!result.ok || !result.status) {
        setErrorCode(result.errorCode || null);
        setError(
          result.error || "Could not link Gmail with Google SSO. Please try again.",
        );
        return;
      }
      onLinked(result.status, result.totalMessages);
      onClose();
    } finally {
      setIsConnecting(false);
    }
  };

  const handlePushAlertsFallback = () => {
    onClose();
    onUsePushAlerts?.();
  };

  return (
    <Dialog open={open} onOpenChange={(next) => !next && !isConnecting && onClose()}>
      <DialogContent className="w-[calc(100vw-2rem)] max-w-[390px] rounded-3xl border-border bg-card text-foreground p-6 max-h-[85dvh] overflow-y-auto">
        <DialogHeader className="space-y-2 text-left">
          <div className="w-11 h-11 rounded-2xl bg-primary/12 border border-primary/20 flex items-center justify-center text-primary">
            <Mail className="w-5 h-5" />
          </div>
          <DialogTitle className="text-lg font-bold font-heading leading-snug">
            Connect Email (Passwordless SSO)
          </DialogTitle>
          <DialogDescription className="text-xs text-muted-foreground leading-relaxed">
            Grant read-only access with Google Sign-In — no email password or App Password is ever
            asked. Fetches verified bank &amp; UPI alerts (including ≤ ₹500) directly on your device.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3 mt-2">
          {/* Primary SSO Button */}
          <button
            type="button"
            disabled={isConnecting}
            onClick={handleGoogleSso}
            className="w-full py-3.5 px-4 rounded-2xl bg-white dark:bg-zinc-900 border border-border shadow-sm hover:bg-secondary/50 text-foreground text-sm font-bold active:scale-[0.98] transition-all flex items-center justify-center gap-2.5 disabled:opacity-60"
          >
            {isConnecting ? (
              <Loader2 className="w-4 h-4 animate-spin text-primary" />
            ) : (
              <GoogleIcon className="w-4 h-4 shrink-0" />
            )}
            <span>
              {isConnecting ? "Authorizing with Google..." : "Continue with Google (Gmail)"}
            </span>
          </button>

          {!isNative && (
            <div className="rounded-2xl bg-secondary/55 border border-border/60 p-3 space-y-2.5 text-[11px] text-muted-foreground leading-relaxed">
              <div className="flex items-start gap-2.5">
                <ShieldCheck className="w-4 h-4 text-primary shrink-0 mt-0.5" />
                <span>
                  On the web preview, Google Gmail SSO is unavailable because it runs directly inside
                  the Android app via Google Play Services (zero passwords, zero backend storage).
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  window.setTimeout(() => {
                    const el = document.getElementById("local-live-tester");
                    el?.scrollIntoView({ behavior: "smooth", block: "center" });
                  }, 150);
                }}
                className="w-full py-2 px-3 rounded-xl bg-primary/12 hover:bg-primary/20 border border-primary/25 text-primary text-[11px] font-bold transition-colors"
              >
                Open Local Sync Simulator (Test ₹100–₹500 Emails)
              </button>
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="rounded-2xl bg-amber-500/10 border border-amber-500/30 p-3 flex items-start gap-2.5 text-[11px] text-amber-800 dark:text-amber-200 leading-relaxed"
            >
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-500" />
              <div className="space-y-2 min-w-0 flex-1">
                <p className="font-semibold">{error}</p>
                {errorCode === "oauth_not_configured" && (
                  <div className="space-y-2 text-[10px] opacity-95">
                    <ol className="list-decimal pl-4 space-y-1">
                      <li>
                        Enable <strong>Gmail API</strong> in Google Cloud Console → APIs &amp;
                        Services → Library.
                      </li>
                      <li>
                        In <strong>Google Auth Platform → Audience / OAuth consent screen</strong>,
                        add the <code className="font-mono">gmail.readonly</code> scope and add your
                        Gmail under <strong>Test users</strong>.
                      </li>
                      <li>
                        In <strong>Clients / Credentials → Create OAuth Client ID → Android</strong>,
                        set package <code className="font-mono">com.expense_buddy.app</code> and
                        the signing SHA-1 below.
                      </li>
                    </ol>
                    {signingSha1 && (
                      <div className="rounded-xl bg-background/70 border border-amber-500/25 p-2 flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-[9px] uppercase tracking-wider font-bold opacity-75">
                            App Signing SHA-1
                          </div>
                          <code className="font-mono text-[9.5px] break-all select-all">
                            {signingSha1}
                          </code>
                        </div>
                        <button
                          type="button"
                          onClick={handleCopySha1}
                          className="shrink-0 px-2.5 py-1.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 text-amber-900 dark:text-amber-100 font-bold text-[10px] flex items-center gap-1 transition-colors"
                        >
                          {copiedSha1 ? (
                            <>
                              <Check className="w-3 h-3" />
                              Copied
                            </>
                          ) : (
                            <>
                              <Copy className="w-3 h-3" />
                              Copy SHA-1
                            </>
                          )}
                        </button>
                      </div>
                    )}
                    <p className="opacity-85">
                      Meanwhile, use Bank Email Push Alerts below!
                    </p>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Secondary Passwordless Option for Outlook / Yahoo / Samsung / Gmail */}
          <div className="relative py-1">
            <div className="absolute inset-0 flex items-center">
              <span className="w-full border-t border-border/60" />
            </div>
            <div className="relative flex justify-center text-[10px] uppercase tracking-wider">
              <span className="bg-card px-2 text-muted-foreground font-semibold">
                Works with all email apps
              </span>
            </div>
          </div>

          <button
            type="button"
            disabled={isConnecting}
            onClick={handlePushAlertsFallback}
            className="w-full py-3 px-4 rounded-2xl bg-secondary/50 hover:bg-secondary border border-border/60 text-foreground text-xs font-bold active:scale-[0.98] transition-all flex items-center justify-center gap-2"
          >
            <BellRing className="w-4 h-4 text-primary shrink-0" />
            <span>Use Bank Email Push Alerts (Outlook, Yahoo, Gmail)</span>
          </button>
          <p className="text-[10px] text-muted-foreground leading-relaxed text-center px-2">
            Detects real-time bank alert notifications from Gmail, Outlook, Samsung Email &amp;
            Yahoo Mail on Android — no password, no OAuth setup required.
          </p>

          {/* Privacy & Limited Use badge */}
          <div className="rounded-2xl bg-primary/8 border border-primary/15 px-3.5 py-2.5 flex items-start gap-2 text-[10px] text-muted-foreground leading-relaxed">
            <Lock className="w-3.5 h-3.5 text-primary shrink-0 mt-0.5" />
            <span>
              Passwordless Google OAuth (gmail.readonly) · Header-first filter · Personal emails
              never opened · On-device only · Revoke anytime
            </span>
          </div>

          <button
            type="button"
            disabled={isConnecting}
            onClick={onClose}
            className="w-full py-2.5 rounded-2xl bg-secondary/60 text-foreground text-xs font-semibold hover:bg-secondary transition-colors"
          >
            Cancel
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
