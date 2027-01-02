package com.expense_buddy.app.upi;

import android.app.Notification;
import android.content.ComponentName;
import android.content.Context;
import android.os.Bundle;
import android.service.notification.NotificationListenerService;
import android.service.notification.StatusBarNotification;
import java.lang.ref.WeakReference;
import java.util.ArrayList;
import java.util.List;

/**
 * Optional, opt-in NotificationListenerService strictly scoped to allowlisted UPI, bank, and
 * email apps in UpiAppRegistry. Never reads SMS/chat apps, never logs raw notification content,
 * and never sends data over the network.
 */
public class UpiNotificationListenerService extends NotificationListenerService {

    private static volatile boolean listenerConnected = false;
    private static WeakReference<UpiNotificationListenerService> activeService =
            new WeakReference<>(null);

    public static boolean isListenerConnected() {
        return listenerConnected;
    }

    public static boolean requestServiceRebind(Context context) {
        if (context == null) return false;
        try {
            ComponentName cn = new ComponentName(
                    context.getApplicationContext(),
                    UpiNotificationListenerService.class);
            NotificationListenerService.requestRebind(cn);
            return true;
        } catch (Exception ignored) {
            return false;
        }
    }

    public static int scanActiveNotifications(Context context) {
        if (context == null || !UpiStore.isEnabled(context)) return 0;
        UpiNotificationListenerService svc = activeService.get();
        if (svc == null || !listenerConnected) {
            requestServiceRebind(context);
            return 0;
        }
        int added = 0;
        try {
            StatusBarNotification[] active = svc.getActiveNotifications();
            if (active != null) {
                for (StatusBarNotification sbn : active) {
                    added += processStatusBarNotification(context, sbn);
                }
            }
        } catch (Exception ignored) {
            // Service may have disconnected mid-scan
        }
        return added;
    }

    @Override
    public void onListenerConnected() {
        super.onListenerConnected();
        listenerConnected = true;
        activeService = new WeakReference<>(this);
        if (UpiStore.isEnabled(this)) {
            scanActiveNotifications(this);
        }
    }

    @Override
    public void onListenerDisconnected() {
        listenerConnected = false;
        UpiNotificationListenerService current = activeService.get();
        if (current == this) {
            activeService.clear();
        }
        super.onListenerDisconnected();
    }

    @Override
    public void onDestroy() {
        listenerConnected = false;
        UpiNotificationListenerService current = activeService.get();
        if (current == this) {
            activeService.clear();
        }
        super.onDestroy();
    }

    @Override
    public void onNotificationPosted(StatusBarNotification sbn) {
        processStatusBarNotification(this, sbn);
    }

    private static int processStatusBarNotification(Context context, StatusBarNotification sbn) {
        if (context == null || sbn == null) return 0;

        // Dual gate: must be explicitly enabled inside Expense Buddy settings
        if (!UpiStore.isEnabled(context)) return 0;

        Notification notification = sbn.getNotification();
        if (notification == null) return 0;

        // Ignore ongoing/sticky notifications and group summaries
        int flags = notification.flags;
        if ((flags & Notification.FLAG_ONGOING_EVENT) != 0) return 0;
        if ((flags & Notification.FLAG_GROUP_SUMMARY) != 0) return 0;

        String packageName = sbn.getPackageName();
        if (!UpiStore.isPackageAllowed(context, packageName)) return 0;

        UpiAppRegistry.UpiAppInfo appInfo = UpiAppRegistry.getAnyByPackage(packageName);
        if (appInfo != null) {
            UpiStore.recordLastSeenAllowed(context, appInfo.label, System.currentTimeMillis());
        }

        long postTime = sbn.getPostTime() > 0 ? sbn.getPostTime() : System.currentTimeMillis();
        List<UpiNotificationParser.ParsedUpiNotification> parsedList =
                extractAndParse(packageName, notification, postTime);

        int enqueued = 0;
        for (UpiNotificationParser.ParsedUpiNotification parsed : parsedList) {
            if (parsed == null) continue;
            if ("income".equals(parsed.type) && !UpiStore.isTrackIncome(context)) continue;

            if (UpiStore.isDuplicateAndRecord(
                    context,
                    parsed.fingerprint,
                    parsed.crossSourceKey,
                    parsed.sourceKind,
                    System.currentTimeMillis())) {
                continue;
            }

            UpiStore.recordLastAlertAt(context, System.currentTimeMillis());
            UpiStore.enqueuePending(context, parsed);
            UpiTrackerPlugin.emitTransactionIfAttached(parsed);
            enqueued++;
        }
        return enqueued;
    }

    private static List<UpiNotificationParser.ParsedUpiNotification> extractAndParse(
            String packageName, Notification notification, long postTime) {
        List<UpiNotificationParser.ParsedUpiNotification> results = new ArrayList<>();
        Bundle extras = notification.extras;
        if (extras == null) return results;

        String titleBase = charSeqToString(extras.getCharSequence(Notification.EXTRA_TITLE));
        String titleBig = charSeqToString(extras.getCharSequence(Notification.EXTRA_TITLE_BIG));
        String title = combineDistinct(titleBase, titleBig);

        String text = charSeqToString(extras.getCharSequence(Notification.EXTRA_TEXT));
        String bigText = charSeqToString(extras.getCharSequence(Notification.EXTRA_BIG_TEXT));
        String subText = charSeqToString(extras.getCharSequence(Notification.EXTRA_SUB_TEXT));
        String body = combineDistinct(combineDistinct(text, bigText), subText);

        // Parse strictly in memory; raw title/body are immediately discarded and never logged
        UpiNotificationParser.ParsedUpiNotification primary =
                UpiNotificationParser.parse(packageName, title, body, postTime);
        if (primary != null) {
            results.add(primary);
            return results;
        }

        // InboxStyle fallback (e.g. stacked Gmail notifications): parse each line individually
        CharSequence[] lines = extras.getCharSequenceArray(Notification.EXTRA_TEXT_LINES);
        if (lines != null && lines.length > 0) {
            for (int i = lines.length - 1; i >= 0; i--) {
                String line = charSeqToString(lines[i]);
                if (line.isEmpty()) continue;
                UpiNotificationParser.ParsedUpiNotification parsedLine =
                        UpiNotificationParser.parse(packageName, title, line, postTime);
                if (parsedLine != null) {
                    results.add(parsedLine);
                }
            }
        }
        return results;
    }

    private static String charSeqToString(CharSequence cs) {
        return cs == null ? "" : cs.toString().trim();
    }

    private static String combineDistinct(String first, String second) {
        String a = first == null ? "" : first.trim();
        String b = second == null ? "" : second.trim();
        if (a.isEmpty()) return b;
        if (b.isEmpty()) return a;
        if (a.equalsIgnoreCase(b) || a.contains(b)) return a;
        if (b.contains(a)) return b;
        return a + " " + b;
    }
}
