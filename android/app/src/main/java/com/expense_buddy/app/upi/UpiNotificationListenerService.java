package com.expense_buddy.app.upi;

import android.app.Notification;
import android.os.Bundle;
import android.service.notification.NotificationListenerService;
import android.service.notification.StatusBarNotification;

/**
 * Optional, opt-in NotificationListenerService strictly scoped to allowlisted UPI, bank, and
 * email apps in UpiAppRegistry. Never reads SMS/chat apps, never logs raw notification content,
 * and never sends data over the network.
 */
public class UpiNotificationListenerService extends NotificationListenerService {

    private static volatile boolean listenerConnected = false;

    public static boolean isListenerConnected() {
        return listenerConnected;
    }

    @Override
    public void onListenerConnected() {
        super.onListenerConnected();
        listenerConnected = true;
    }

    @Override
    public void onListenerDisconnected() {
        listenerConnected = false;
        super.onListenerDisconnected();
    }

    @Override
    public void onNotificationPosted(StatusBarNotification sbn) {
        if (sbn == null) return;

        // Dual gate: must be explicitly enabled inside Expense Buddy settings
        if (!UpiStore.isEnabled(this)) return;

        Notification notification = sbn.getNotification();
        if (notification == null) return;

        // Ignore ongoing/sticky notifications and group summaries
        int flags = notification.flags;
        if ((flags & Notification.FLAG_ONGOING_EVENT) != 0) return;
        if ((flags & Notification.FLAG_GROUP_SUMMARY) != 0) return;

        String packageName = sbn.getPackageName();
        if (!UpiStore.isPackageAllowed(this, packageName)) return;

        Bundle extras = notification.extras;
        if (extras == null) return;

        CharSequence titleSeq = extras.getCharSequence(Notification.EXTRA_TITLE);
        CharSequence bigTextSeq = extras.getCharSequence(Notification.EXTRA_BIG_TEXT);
        CharSequence textSeq = extras.getCharSequence(Notification.EXTRA_TEXT);

        String title = titleSeq != null ? titleSeq.toString() : "";
        String body = bigTextSeq != null && bigTextSeq.length() > 0
                ? bigTextSeq.toString()
                : (textSeq != null ? textSeq.toString() : "");

        if (body.trim().length() < 8) {
            CharSequence[] lines = extras.getCharSequenceArray(Notification.EXTRA_TEXT_LINES);
            if (lines != null && lines.length > 0) {
                for (int i = lines.length - 1; i >= 0; i--) {
                    if (lines[i] != null && lines[i].length() > 0) {
                        body = lines[i].toString();
                        break;
                    }
                }
            }
        }

        long postTime = sbn.getPostTime() > 0 ? sbn.getPostTime() : System.currentTimeMillis();

        // Parse strictly in memory; raw title/body are immediately discarded and never logged
        UpiNotificationParser.ParsedUpiNotification parsed =
                UpiNotificationParser.parse(packageName, title, body, postTime);

        if (parsed == null) return;
        if ("income".equals(parsed.type) && !UpiStore.isTrackIncome(this)) return;

        if (UpiStore.isDuplicateAndRecord(
                this,
                parsed.fingerprint,
                parsed.crossSourceKey,
                parsed.sourceKind,
                System.currentTimeMillis())) {
            return;
        }

        UpiStore.recordLastAlertAt(this, System.currentTimeMillis());
        UpiStore.enqueuePending(this, parsed);
        UpiTrackerPlugin.emitTransactionIfAttached(parsed);
    }
}
