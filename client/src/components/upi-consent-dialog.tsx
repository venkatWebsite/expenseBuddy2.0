import React from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { CheckCircle2, Lock, ShieldCheck, XCircle } from "lucide-react";

interface UpiConsentDialogProps {
  open: boolean;
  onAgree: () => void;
  onDecline: () => void;
}

/**
 * Google Play Prominent Disclosure & Consent modal displayed inside Expense Buddy
 * before requesting Android Notification Access for optional UPI, bank app, and
 * verified bank email alert tracking.
 */
export default function UpiConsentDialog({
  open,
  onAgree,
  onDecline,
}: UpiConsentDialogProps) {
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onDecline()}>
      <DialogContent className="w-[calc(100vw-2rem)] max-w-[380px] rounded-3xl border-border bg-card text-foreground p-6 max-h-[85dvh] overflow-y-auto">
        <DialogHeader className="space-y-3 text-left">
          <div className="w-12 h-12 rounded-2xl bg-primary/12 border border-primary/20 flex items-center justify-center text-primary">
            <ShieldCheck className="w-6 h-6" />
          </div>
          <DialogTitle className="text-lg font-bold font-heading leading-snug">
            Enable Optional Payment Tracking
          </DialogTitle>
          <DialogDescription className="text-xs text-muted-foreground leading-relaxed">
            To automatically detect merchant and peer-to-peer payments (including transactions under
            ₹500), Expense Buddy asks for Android <strong>Notification Access</strong>. This feature
            is 100% optional and stays completely on your device.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3 my-3 text-xs">
          <div className="rounded-2xl bg-secondary/50 border border-border/60 p-3.5 space-y-2">
            <p className="font-bold text-foreground flex items-center gap-1.5">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
              What Expense Buddy reads
            </p>
            <p className="text-muted-foreground leading-relaxed pl-5">
              Payment alerts from your enabled UPI apps (Google Pay, PhonePe, and Paytm by default),
              verified DLT <strong>Bank SMS notification alerts</strong> (via Notification Access
              only — zero <code>READ_SMS</code>), Indian bank app alerts, and verified bank-sender
              emails. Detected payments <strong>Auto-Save</strong> directly to your balance and
              history (switchable to Review Inbox anytime). You can toggle each source off
              individually.
            </p>
          </div>

          <div className="rounded-2xl bg-secondary/50 border border-border/60 p-3.5 space-y-2">
            <p className="font-bold text-foreground flex items-center gap-1.5">
              <XCircle className="w-3.5 h-3.5 text-rose-500 shrink-0" />
              What is never accessed or uploaded
            </p>
            <ul className="text-muted-foreground space-y-1 pl-5 list-disc leading-relaxed">
              <li>Zero SMS inbox (<code>READ_SMS</code> / <code>RECEIVE_SMS</code>), bank logins, or Accessibility access</li>
              <li>No WhatsApp, Telegram, or personal chat notifications</li>
              <li>Phone numbers, personal contacts, <code>-P</code> promo senders, personal emails, statements, OTPs, PINs, VPAs, account numbers &amp; UTRs are dropped/stripped in memory</li>
              <li>Zero notification text is ever saved or sent to any server</li>
            </ul>
          </div>

          <div className="rounded-2xl bg-primary/8 border border-primary/15 p-3 flex items-start gap-2 text-[11px] text-muted-foreground leading-relaxed">
            <Lock className="w-3.5 h-3.5 text-primary shrink-0 mt-0.5" />
            <span>
              You can turn this off anytime in Profile or Android Settings. (Sideloaded APK
              testers on Android 13+ may first tap <em>App info → ⋮ → Allow restricted
              settings</em>; Play Store installs toggle directly.)
            </span>
          </div>
        </div>

        <div className="flex flex-col gap-2 pt-2">
          <button
            type="button"
            onClick={onAgree}
            className="w-full py-3.5 rounded-2xl bg-primary text-primary-foreground text-sm font-bold shadow-lg shadow-primary/20 active:scale-[0.98] transition-all"
          >
            Agree &amp; Continue to Settings
          </button>
          <button
            type="button"
            onClick={onDecline}
            className="w-full py-3 rounded-2xl bg-secondary/70 text-foreground text-sm font-semibold hover:bg-secondary transition-colors"
          >
            Not Now
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
