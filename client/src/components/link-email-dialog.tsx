import React, { useEffect, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  AlertTriangle,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  Mail,
  Server,
} from "lucide-react";
import {
  EMAIL_PROVIDERS,
  EMAIL_PROVIDER_BY_ID,
  detectEmailProvider,
  type EmailProviderId,
} from "@shared/email-mime";
import { linkEmailAccount, type EmailSyncStatus } from "@/lib/email-sync";
import { cn } from "@/lib/utils";

interface LinkEmailDialogProps {
  open: boolean;
  initialEmail?: string;
  initialHost?: string;
  initialProvider?: string;
  onClose: () => void;
  onLinked: (status: EmailSyncStatus, totalMessages?: number) => void;
}

const CHIP_PROVIDERS = EMAIL_PROVIDERS.filter((p) => p.id !== "zoho_com" && p.id !== "aol");

export default function LinkEmailDialog({
  open,
  initialEmail = "",
  initialHost = "",
  initialProvider = "",
  onClose,
  onLinked,
}: LinkEmailDialogProps) {
  const [email, setEmail] = useState(initialEmail);
  const [providerId, setProviderId] = useState<EmailProviderId>("gmail");
  const [host, setHost] = useState(initialHost);
  const [hostManuallyEdited, setHostManuallyEdited] = useState(false);
  const [showServerEdit, setShowServerEdit] = useState(false);
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [isVerifying, setIsVerifying] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setPassword("");
    setShowPassword(false);
    setEmail(initialEmail);
    const detected = initialEmail ? detectEmailProvider(initialEmail) : null;
    const presetFromProp =
      initialProvider && initialProvider in EMAIL_PROVIDER_BY_ID
        ? EMAIL_PROVIDER_BY_ID[initialProvider as EmailProviderId]
        : null;
    const resolved = presetFromProp || detected || EMAIL_PROVIDER_BY_ID.gmail;
    setProviderId(resolved.id);
    setHost(initialHost || resolved.host || "");
    setHostManuallyEdited(Boolean(initialHost));
    setShowServerEdit(resolved.id === "custom");
  }, [open, initialEmail, initialHost, initialProvider]);

  const activeProvider = EMAIL_PROVIDER_BY_ID[providerId] || EMAIL_PROVIDER_BY_ID.custom;

  const handleEmailChange = (val: string) => {
    setEmail(val);
    setError(null);
    if (!hostManuallyEdited && val.includes("@")) {
      const detected = detectEmailProvider(val);
      setProviderId(detected.id);
      setHost(detected.host);
      if (detected.id === "custom") {
        setShowServerEdit(true);
      }
    }
  };

  const handleProviderSelect = (id: EmailProviderId) => {
    setProviderId(id);
    setError(null);
    const preset = EMAIL_PROVIDER_BY_ID[id];
    setHostManuallyEdited(false);
    setHost(preset.host);
    setShowServerEdit(id === "custom");
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const cleanEmail = email.trim();
    const cleanHost = host.trim();
    if (!cleanEmail || !cleanEmail.includes("@")) {
      setError("Enter a valid email address.");
      return;
    }
    if (!cleanHost) {
      setError("Enter your provider's IMAP server host (e.g. imap.gmail.com).");
      return;
    }
    if (!password) {
      setError("Enter your App Password to verify IMAP access.");
      return;
    }

    setIsVerifying(true);
    try {
      const result = await linkEmailAccount({
        email: cleanEmail,
        host: cleanHost,
        port: 993,
        provider: providerId,
        password,
      });
      if (!result.ok || !result.status) {
        setError(result.error || "Verification failed. Check your server host and App Password.");
        return;
      }
      onLinked(result.status, result.totalMessages);
      onClose();
    } finally {
      setIsVerifying(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => !next && !isVerifying && onClose()}>
      <DialogContent className="max-w-[390px] rounded-3xl border-border bg-card text-foreground p-6 max-h-[90dvh] overflow-y-auto">
        <DialogHeader className="space-y-2 text-left">
          <div className="w-11 h-11 rounded-2xl bg-primary/12 border border-primary/20 flex items-center justify-center text-primary">
            <Mail className="w-5 h-5" />
          </div>
          <DialogTitle className="text-lg font-bold font-heading leading-snug">
            Link Email Account
          </DialogTitle>
          <DialogDescription className="text-xs text-muted-foreground leading-relaxed">
            Connect any IMAP email to fetch verified bank &amp; UPI payment alerts (including ≤ ₹500)
            for Today or custom dates.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4 mt-2">
          {/* Provider chips */}
          <div className="space-y-1.5">
            <span className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider ml-0.5">
              Email Provider
            </span>
            <div className="flex flex-wrap gap-1.5">
              {CHIP_PROVIDERS.map((p) => {
                const active = providerId === p.id || (p.id === "zoho_in" && providerId === "zoho_com");
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => handleProviderSelect(p.id)}
                    className={cn(
                      "px-2.5 py-1.5 rounded-xl text-[11px] font-semibold border transition-all active:scale-95",
                      active
                        ? "bg-primary text-primary-foreground border-primary shadow-sm"
                        : "bg-secondary/45 text-muted-foreground border-border/60 hover:text-foreground",
                    )}
                  >
                    {p.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Email */}
          <div className="space-y-1.5">
            <label
              htmlFor="link-email-address"
              className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider ml-0.5"
            >
              Email Address
            </label>
            <input
              id="link-email-address"
              type="email"
              value={email}
              onChange={(e) => handleEmailChange(e.target.value)}
              placeholder="you@gmail.com"
              autoComplete="email"
              className="w-full bg-secondary/40 border border-border/60 focus:border-primary/40 rounded-xl px-3.5 py-2.5 text-sm font-medium outline-none transition-all"
              required
            />
          </div>

          {/* Outlook OAuth notice */}
          {activeProvider.requiresOAuthNotice && (
            <div
              role="alert"
              className="rounded-2xl bg-amber-500/12 border border-amber-500/30 p-3 flex items-start gap-2.5 text-[11px] text-amber-800 dark:text-amber-200 leading-relaxed"
            >
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-500" />
              <span>{activeProvider.appPasswordHint}</span>
            </div>
          )}

          {/* IMAP Host */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label
                htmlFor="link-email-host"
                className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider ml-0.5"
              >
                IMAP Server
              </label>
              <div className="flex items-center gap-2">
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-500/12 text-emerald-700 dark:text-emerald-400">
                  993 (TLS)
                </span>
                {providerId !== "custom" && (
                  <button
                    type="button"
                    onClick={() => setShowServerEdit((v) => !v)}
                    className="text-[10px] font-semibold text-primary hover:underline"
                  >
                    {showServerEdit ? "Hide" : "Edit server"}
                  </button>
                )}
              </div>
            </div>
            {showServerEdit || providerId === "custom" ? (
              <div className="relative">
                <Server className="w-3.5 h-3.5 text-muted-foreground/60 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="link-email-host"
                  type="text"
                  value={host}
                  onChange={(e) => {
                    setHost(e.target.value);
                    setHostManuallyEdited(true);
                    setError(null);
                  }}
                  placeholder="imap.example.com"
                  className="w-full bg-secondary/40 border border-border/60 focus:border-primary/40 rounded-xl pl-9 pr-3 py-2 text-xs font-mono outline-none transition-all"
                  required
                />
              </div>
            ) : (
              <div className="rounded-xl bg-secondary/35 border border-border/50 px-3 py-2 text-xs font-mono text-muted-foreground flex items-center gap-2">
                <Server className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">{host || "Auto-detected from email"}</span>
              </div>
            )}
          </div>

          {/* App Password */}
          <div className="space-y-1.5">
            <label
              htmlFor="link-email-password"
              className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider ml-0.5"
            >
              App Password
            </label>
            <div className="relative">
              <input
                id="link-email-password"
                type={showPassword ? "text" : "password"}
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  setError(null);
                }}
                placeholder={providerId === "gmail" ? "xxxx xxxx xxxx xxxx" : "Enter App Password"}
                autoComplete="off"
                className="w-full bg-secondary/40 border border-border/60 focus:border-primary/40 rounded-xl pl-3.5 pr-10 py-2.5 text-sm font-medium outline-none transition-all"
                required
              />
              <button
                type="button"
                aria-label={showPassword ? "Hide password" : "Show password"}
                onClick={() => setShowPassword((v) => !v)}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground p-1"
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
            {!activeProvider.requiresOAuthNotice && (
              <p className="text-[10px] text-muted-foreground leading-relaxed px-0.5">
                {activeProvider.appPasswordHint}
              </p>
            )}
          </div>

          {/* Privacy strip */}
          <div className="rounded-2xl bg-primary/8 border border-primary/15 px-3 py-2.5 flex items-start gap-2 text-[10px] text-muted-foreground leading-relaxed">
            <Lock className="w-3.5 h-3.5 text-primary shrink-0 mt-0.5" />
            <span>
              Read-only IMAP over TLS (993) · Personal emails are never opened · Encrypted on device
            </span>
          </div>

          {error && (
            <div
              role="alert"
              className="rounded-2xl bg-rose-500/10 border border-rose-500/25 px-3 py-2.5 text-[11px] font-medium text-rose-600 dark:text-rose-400 leading-snug"
            >
              {error}
            </div>
          )}

          <div className="flex flex-col gap-2 pt-1">
            <button
              type="submit"
              disabled={isVerifying}
              className="w-full py-3 rounded-2xl bg-primary text-primary-foreground text-sm font-bold shadow-lg shadow-primary/20 active:scale-[0.98] transition-all flex items-center justify-center gap-2 disabled:opacity-60"
            >
              {isVerifying && <Loader2 className="w-4 h-4 animate-spin" />}
              {isVerifying ? "Verifying IMAP..." : "Verify & Link Email"}
            </button>
            <button
              type="button"
              disabled={isVerifying}
              onClick={onClose}
              className="w-full py-2.5 rounded-2xl bg-secondary/60 text-foreground text-xs font-semibold hover:bg-secondary transition-colors"
            >
              Cancel
            </button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
