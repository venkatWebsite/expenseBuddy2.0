package com.expense_buddy.app.upi;

import android.app.Notification;
import android.app.Person;
import android.content.ComponentName;
import android.content.Context;
import android.os.Build;
import android.os.Bundle;
import android.os.Parcelable;
import android.service.notification.NotificationListenerService;
import android.service.notification.StatusBarNotification;
import java.lang.ref.WeakReference;
import java.util.ArrayList;
import java.util.List;

/**
 * Optional, opt-in NotificationListenerService strictly scoped to allowlisted UPI, bank, email,
 * and verified DLT bank-SMS notifications in UpiAppRegistry (zero READ_SMS permission, zero
 * personal chat apps). Never logs raw notification content and never sends data over the network.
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
        if (UpiStore.isEnabled(this)) {
            requestServiceRebind(this);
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

    private static String resolveDisplayLabel(String packageName, UpiAppRegistry.UpiAppInfo appInfo) {
        String smsName = UpiAppRegistry.getSmsAppDisplayName(packageName);
        if (smsName != null) return smsName;
        String emailName = UpiAppRegistry.getEmailClientDisplayName(packageName);
        if (emailName != null) return emailName;
        return appInfo.label;
    }

    private static boolean hasRichMessageLines(Notification notification) {
        Bundle extras = notification.extras;
        if (extras == null) return false;
        try {
            Parcelable[] rawMessages = extras.getParcelableArray(Notification.EXTRA_MESSAGES);
            if (rawMessages != null && rawMessages.length > 0) return true;
        } catch (Exception ignored) {
            // ignore
        }
        CharSequence[] lines = extras.getCharSequenceArray(Notification.EXTRA_TEXT_LINES);
        return lines != null && lines.length > 0;
    }

    private static int processStatusBarNotification(Context context, StatusBarNotification sbn) {
        if (context == null || sbn == null) return 0;

        String packageName = sbn.getPackageName();
        UpiAppRegistry.UpiAppInfo appInfo = UpiAppRegistry.getAnyByPackage(packageName);
        if (appInfo == null) return 0;

        long now = System.currentTimeMillis();
        String displayLabel = resolveDisplayLabel(packageName, appInfo);

        // Dual gate: must be explicitly enabled inside Expense Buddy settings (reads zero notification text)
        if (!UpiStore.isEnabled(context)) {
            UpiStore.recordLastDiag(context, "master_off", displayLabel, now);
            return 0;
        }

        Notification notification = sbn.getNotification();
        if (notification == null) return 0;

        // Ignore ongoing/sticky notifications; allow FLAG_GROUP_SUMMARY only if it carries message/line payloads
        int flags = notification.flags;
        if ((flags & Notification.FLAG_ONGOING_EVENT) != 0) return 0;
        if ((flags & Notification.FLAG_GROUP_SUMMARY) != 0 && !hasRichMessageLines(notification)) {
            return 0;
        }

        if (!UpiStore.isPackageAllowed(context, packageName)) {
            UpiStore.recordLastDiag(context, "source_disabled", displayLabel, now);
            return 0;
        }

        UpiStore.recordLastSeenAllowed(context, displayLabel, now);

        long postTime = sbn.getPostTime() > 0 ? sbn.getPostTime() : now;
        String[] lastDiagHolder = new String[] { "no_match" };
        List<UpiNotificationParser.ParsedUpiNotification> parsedList =
                extractAndParse(packageName, notification, postTime, lastDiagHolder);

        if (parsedList.isEmpty()) {
            UpiStore.recordLastDiag(context, lastDiagHolder[0], displayLabel, now);
            return 0;
        }

        int enqueued = 0;
        for (UpiNotificationParser.ParsedUpiNotification parsed : parsedList) {
            if (parsed == null) continue;
            if ("income".equals(parsed.type) && !UpiStore.isTrackIncome(context)) {
                UpiStore.recordLastDiag(context, "income_skipped", parsed.upiAppLabel, now);
                continue;
            }

            if (UpiStore.isDuplicateAndRecord(
                    context,
                    parsed.fingerprint,
                    parsed.crossSourceKey,
                    parsed.sourceKind,
                    now)) {
                UpiStore.recordLastDiag(context, "duplicate", parsed.upiAppLabel, now);
                continue;
            }

            UpiStore.recordLastAlertAt(context, now);
            UpiStore.recordLastDiag(context, "captured", parsed.upiAppLabel, now);
            UpiStore.enqueuePending(context, parsed);
            UpiTrackerPlugin.emitTransactionIfAttached(parsed);
            enqueued++;
        }
        return enqueued;
    }

    private static List<UpiNotificationParser.ParsedUpiNotification> extractAndParse(
            String packageName, Notification notification, long postTime, String[] lastDiagHolder) {
        List<UpiNotificationParser.ParsedUpiNotification> results = new ArrayList<>();
        Bundle extras = notification.extras;
        if (extras == null) return results;

        String titleBase = charSeqToString(extras.getCharSequence(Notification.EXTRA_TITLE));
        String titleBig = charSeqToString(extras.getCharSequence(Notification.EXTRA_TITLE_BIG));
        String title = combineDistinct(titleBase, titleBig);
        String conversationTitle = charSeqToString(
                extras.getCharSequence(Notification.EXTRA_CONVERSATION_TITLE));

        // MessagingStyle extraction (Google Messages, Samsung Messages, etc. — API 24+)
        try {
            Parcelable[] rawMessages = extras.getParcelableArray(Notification.EXTRA_MESSAGES);
            if (rawMessages != null && rawMessages.length > 0) {
                for (int i = rawMessages.length - 1; i >= 0; i--) {
                    if (!(rawMessages[i] instanceof Bundle)) continue;
                    Bundle msg = (Bundle) rawMessages[i];
                    String msgText = charSeqToString(msg.getCharSequence("text"));
                    if (msgText.isEmpty()) continue;

                    String sender = charSeqToString(msg.getCharSequence("sender"));
                    if (sender.isEmpty() && Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                        try {
                            Person person = msg.getParcelable("sender_person");
                            if (person != null) {
                                sender = charSeqToString(person.getName());
                            }
                        } catch (Exception ignored) {
                            // fall through to conversationTitle/title
                        }
                    }
                    if (sender.isEmpty()) sender = conversationTitle;
                    if (sender.isEmpty()) sender = title;

                    long msgTime = msg.getLong("time", postTime);
                    if (msgTime <= 0L) msgTime = postTime;

                    UpiNotificationParser.ParseDiagnostic diag =
                            UpiNotificationParser.parseWithDiagnostic(packageName, sender, msgText, msgTime);
                    if (diag.parsed == null && !title.isEmpty() && !title.equalsIgnoreCase(sender)) {
                        diag = UpiNotificationParser.parseWithDiagnostic(packageName, title, msgText, msgTime);
                    }
                    if (diag.parsed != null) {
                        results.add(diag.parsed);
                    } else if (lastDiagHolder != null && diag.diagCode != null) {
                        lastDiagHolder[0] = diag.diagCode;
                    }
                }
                if (!results.isEmpty()) {
                    return results;
                }
            }
        } catch (Exception ignored) {
            // Fall through to standard title/body extraction
        }

        String text = charSeqToString(extras.getCharSequence(Notification.EXTRA_TEXT));
        String bigText = charSeqToString(extras.getCharSequence(Notification.EXTRA_BIG_TEXT));
        String subText = charSeqToString(extras.getCharSequence(Notification.EXTRA_SUB_TEXT));
        String body = combineDistinct(combineDistinct(text, bigText), subText);

        // Parse strictly in memory; raw title/body are immediately discarded and never logged
        UpiNotificationParser.ParseDiagnostic primary =
                UpiNotificationParser.parseWithDiagnostic(packageName, title, body, postTime);
        if (primary.parsed != null) {
            results.add(primary.parsed);
            return results;
        }
        if (lastDiagHolder != null && primary.diagCode != null) {
            lastDiagHolder[0] = primary.diagCode;
        }

        // InboxStyle fallback (e.g. stacked Gmail notifications): parse each line individually
        CharSequence[] lines = extras.getCharSequenceArray(Notification.EXTRA_TEXT_LINES);
        if (lines != null && lines.length > 0) {
            for (int i = lines.length - 1; i >= 0; i--) {
                String line = charSeqToString(lines[i]);
                if (line.isEmpty()) continue;
                UpiNotificationParser.ParseDiagnostic lineDiag =
                        UpiNotificationParser.parseWithDiagnostic(packageName, title, line, postTime);
                if (lineDiag.parsed != null) {
                    results.add(lineDiag.parsed);
                } else if (lastDiagHolder != null && lineDiag.diagCode != null) {
                    lastDiagHolder[0] = lineDiag.diagCode;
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
