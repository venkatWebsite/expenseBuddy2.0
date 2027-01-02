package com.expense_buddy.app.upi;

import android.content.Context;
import android.content.SharedPreferences;
import java.util.HashSet;
import java.util.Set;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Private on-device store (MODE_PRIVATE, allowBackup=false) for optional UPI, Bank App, and
 * Bank Email alert tracking settings plus a bounded FIFO queue of sanitized transactions.
 * Raw notification text is never written to disk.
 */
public final class UpiStore {

    private static final String PREFS_NAME = "expense_buddy_upi_prefs";
    private static final String KEY_ENABLED = "enabled";
    private static final String KEY_TRACK_INCOME = "track_income";
    private static final String KEY_TRACK_BANK_APPS = "track_bank_apps";
    private static final String KEY_TRACK_BANK_EMAILS = "track_bank_emails";
    private static final String KEY_TRACK_BANK_SMS = "track_bank_sms";
    private static final String KEY_ENABLED_PACKAGES = "enabled_packages";
    private static final String KEY_PENDING_QUEUE = "pending_queue";
    private static final String KEY_RECENT_FINGERPRINTS = "recent_fingerprints";
    private static final String KEY_LAST_ALERT_AT = "last_alert_at";
    private static final String KEY_LAST_SEEN_AT = "last_seen_at";
    private static final String KEY_LAST_SEEN_APP = "last_seen_app";
    private static final String KEY_LAST_DIAG_STATUS = "last_diag_status";
    private static final String KEY_LAST_DIAG_SOURCE = "last_diag_source";
    private static final String KEY_LAST_DIAG_AT = "last_diag_at";
    private static final String KEY_AUTO_SYNC_12H = "auto_sync_12h";
    private static final String KEY_LAST_AUTO_SYNC_AT = "last_auto_sync_at";

    private static final int MAX_QUEUE_SIZE = 100;
    private static final int MAX_FINGERPRINTS = 100;
    private static final long FINGERPRINT_TTL_MS = 15 * 60 * 1000L; // 15 minutes
    private static final long CROSS_SOURCE_WINDOW_MS = 2 * 60 * 1000L; // 2 minutes
    private static final long EMAIL_CROSS_SOURCE_WINDOW_MS = 10 * 60 * 1000L; // 10 minutes

    private UpiStore() {}

    private static long crossSourceWindow(String sourceA, String sourceB) {
        return ("bank_email".equals(sourceA) || "bank_email".equals(sourceB))
                ? EMAIL_CROSS_SOURCE_WINDOW_MS
                : CROSS_SOURCE_WINDOW_MS;
    }

    private static SharedPreferences prefs(Context context) {
        return context.getApplicationContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
    }

    public static synchronized long getLastAlertAt(Context context) {
        return prefs(context).getLong(KEY_LAST_ALERT_AT, 0L);
    }

    public static synchronized void recordLastAlertAt(Context context, long ts) {
        prefs(context).edit().putLong(KEY_LAST_ALERT_AT, ts).apply();
    }

    public static synchronized long getLastSeenAt(Context context) {
        return prefs(context).getLong(KEY_LAST_SEEN_AT, 0L);
    }

    public static synchronized String getLastSeenApp(Context context) {
        return prefs(context).getString(KEY_LAST_SEEN_APP, "");
    }

    public static synchronized void recordLastSeenAllowed(Context context, String appLabel, long ts) {
        prefs(context).edit()
                .putLong(KEY_LAST_SEEN_AT, ts)
                .putString(KEY_LAST_SEEN_APP, appLabel == null ? "" : appLabel)
                .apply();
    }

    public static synchronized void recordLastDiag(Context context, String status, String sourceLabel, long ts) {
        prefs(context).edit()
                .putString(KEY_LAST_DIAG_STATUS, status == null ? "" : status)
                .putString(KEY_LAST_DIAG_SOURCE, sourceLabel == null ? "" : sourceLabel)
                .putLong(KEY_LAST_DIAG_AT, ts)
                .apply();
    }

    public static synchronized String getLastDiagStatus(Context context) {
        return prefs(context).getString(KEY_LAST_DIAG_STATUS, "");
    }

    public static synchronized String getLastDiagSource(Context context) {
        return prefs(context).getString(KEY_LAST_DIAG_SOURCE, "");
    }

    public static synchronized long getLastDiagAt(Context context) {
        return prefs(context).getLong(KEY_LAST_DIAG_AT, 0L);
    }

    public static synchronized boolean isAutoSync12h(Context context) {
        return prefs(context).getBoolean(KEY_AUTO_SYNC_12H, true);
    }

    public static synchronized void setAutoSync12h(Context context, boolean enabled) {
        prefs(context).edit().putBoolean(KEY_AUTO_SYNC_12H, enabled).apply();
    }

    public static synchronized long getLastAutoSyncAt(Context context) {
        return prefs(context).getLong(KEY_LAST_AUTO_SYNC_AT, 0L);
    }

    public static synchronized void recordLastAutoSyncAt(Context context, long ts) {
        prefs(context).edit().putLong(KEY_LAST_AUTO_SYNC_AT, ts).apply();
    }

    public static synchronized boolean isEnabled(Context context) {
        return prefs(context).getBoolean(KEY_ENABLED, false);
    }

    public static synchronized void setEnabled(Context context, boolean enabled) {
        SharedPreferences.Editor editor = prefs(context).edit().putBoolean(KEY_ENABLED, enabled);
        if (!enabled) {
            editor.remove(KEY_PENDING_QUEUE);
        }
        editor.apply();
    }

    public static synchronized boolean isTrackIncome(Context context) {
        return prefs(context).getBoolean(KEY_TRACK_INCOME, true);
    }

    public static synchronized void setTrackIncome(Context context, boolean trackIncome) {
        prefs(context).edit().putBoolean(KEY_TRACK_INCOME, trackIncome).apply();
    }

    public static synchronized boolean isTrackBankApps(Context context) {
        return prefs(context).getBoolean(KEY_TRACK_BANK_APPS, false);
    }

    public static synchronized void setTrackBankApps(Context context, boolean enabled) {
        prefs(context).edit().putBoolean(KEY_TRACK_BANK_APPS, enabled).apply();
    }

    public static synchronized boolean isTrackBankEmails(Context context) {
        return prefs(context).getBoolean(KEY_TRACK_BANK_EMAILS, false);
    }

    public static synchronized void setTrackBankEmails(Context context, boolean enabled) {
        prefs(context).edit().putBoolean(KEY_TRACK_BANK_EMAILS, enabled).apply();
    }

    public static synchronized boolean isTrackBankSms(Context context) {
        return prefs(context).getBoolean(KEY_TRACK_BANK_SMS, false);
    }

    public static synchronized void setTrackBankSms(Context context, boolean enabled) {
        prefs(context).edit().putBoolean(KEY_TRACK_BANK_SMS, enabled).apply();
    }

    public static synchronized Set<String> getEnabledPackages(Context context) {
        Set<String> stored = prefs(context).getStringSet(KEY_ENABLED_PACKAGES, null);
        if (stored == null) {
            return new HashSet<>(UpiAppRegistry.getDefaultPackages());
        }
        Set<String> filtered = new HashSet<>();
        for (String pkg : stored) {
            if (UpiAppRegistry.isAllowlisted(pkg)) {
                filtered.add(pkg);
            }
        }
        return filtered;
    }

    public static synchronized void setEnabledPackages(Context context, Set<String> packages) {
        Set<String> filtered = new HashSet<>();
        if (packages != null) {
            for (String pkg : packages) {
                if (UpiAppRegistry.isAllowlisted(pkg)) {
                    filtered.add(pkg);
                }
            }
        }
        prefs(context).edit().putStringSet(KEY_ENABLED_PACKAGES, filtered).apply();
    }

    public static synchronized boolean isPackageAllowed(Context context, String packageName) {
        if (UpiAppRegistry.isAllowlisted(packageName)) {
            return getEnabledPackages(context).contains(packageName);
        }
        if (UpiAppRegistry.isBankApp(packageName)) {
            return isTrackBankApps(context);
        }
        if (UpiAppRegistry.isEmailApp(packageName)) {
            return isTrackBankEmails(context);
        }
        if (UpiAppRegistry.isSmsApp(packageName)) {
            return isTrackBankSms(context);
        }
        return false;
    }

    public static synchronized boolean isDuplicateAndRecord(
            Context context, String fingerprint, long nowMs) {
        return isDuplicateAndRecord(context, fingerprint, "", "upi_app", nowMs);
    }

    public static synchronized boolean isDuplicateAndRecord(
            Context context,
            String fingerprint,
            String crossSourceKey,
            String sourceKind,
            long nowMs) {
        if (fingerprint == null || fingerprint.isEmpty()) return false;
        String safeCrossKey = crossSourceKey == null ? "" : crossSourceKey;
        String safeSourceKind = sourceKind == null ? "upi_app" : sourceKind;

        SharedPreferences sp = prefs(context);
        JSONArray existing;
        try {
            existing = new JSONArray(sp.getString(KEY_RECENT_FINGERPRINTS, "[]"));
        } catch (JSONException e) {
            existing = new JSONArray();
        }

        JSONArray fresh = new JSONArray();
        boolean found = false;
        long cutoff = nowMs - FINGERPRINT_TTL_MS;

        for (int i = 0; i < existing.length(); i++) {
            JSONObject entry = existing.optJSONObject(i);
            if (entry == null) continue;
            long ts = entry.optLong("t", 0);
            String fp = entry.optString("f", "");
            String ck = entry.optString("c", "");
            String src = entry.optString("s", "");

            if (ts >= cutoff && !fp.isEmpty()) {
                if (fp.equals(fingerprint)) {
                    found = true;
                } else if (!safeCrossKey.isEmpty()
                        && !ck.isEmpty()
                        && !src.isEmpty()
                        && !src.equals(safeSourceKind)
                        && ck.equals(safeCrossKey)
                        && Math.abs(nowMs - ts) <= crossSourceWindow(src, safeSourceKind)) {
                    found = true;
                }
                fresh.put(entry);
            }
        }

        if (found) {
            return true;
        }

        JSONObject item = new JSONObject();
        try {
            item.put("f", fingerprint);
            item.put("c", safeCrossKey);
            item.put("s", safeSourceKind);
            item.put("t", nowMs);
            fresh.put(item);
        } catch (JSONException ignored) {
            return false;
        }

        // Trim oldest entries if over max cap
        JSONArray capped = new JSONArray();
        int start = Math.max(0, fresh.length() - MAX_FINGERPRINTS);
        for (int i = start; i < fresh.length(); i++) {
            capped.put(fresh.opt(i));
        }
        sp.edit().putString(KEY_RECENT_FINGERPRINTS, capped.toString()).apply();
        return false;
    }

    public static synchronized void enqueuePending(Context context, UpiNotificationParser.ParsedUpiNotification parsed) {
        if (parsed == null) return;
        SharedPreferences sp = prefs(context);
        JSONArray queue;
        try {
            queue = new JSONArray(sp.getString(KEY_PENDING_QUEUE, "[]"));
        } catch (JSONException e) {
            queue = new JSONArray();
        }

        // Prevent duplicate queue insertion (exact or cross-source within window)
        for (int i = 0; i < queue.length(); i++) {
            JSONObject existing = queue.optJSONObject(i);
            if (existing == null) continue;
            if (parsed.fingerprint.equals(existing.optString("fingerprint", ""))) {
                return;
            }
            String existingCross = existing.optString("crossSourceKey", "");
            String existingSrc = existing.optString("sourceKind", "");
            long existingTs = existing.optLong("timestamp", 0);
            if (!parsed.crossSourceKey.isEmpty()
                    && existingCross.equals(parsed.crossSourceKey)
                    && !existingSrc.isEmpty()
                    && !existingSrc.equals(parsed.sourceKind)
                    && Math.abs(parsed.timestamp - existingTs) <= crossSourceWindow(existingSrc, parsed.sourceKind)) {
                return;
            }
        }

        JSONObject json = toJson(parsed);
        if (json == null) return;
        queue.put(json);

        JSONArray capped = new JSONArray();
        int start = Math.max(0, queue.length() - MAX_QUEUE_SIZE);
        for (int i = start; i < queue.length(); i++) {
            capped.put(queue.opt(i));
        }
        sp.edit().putString(KEY_PENDING_QUEUE, capped.toString()).apply();
    }

    public static synchronized JSONArray drainPending(Context context) {
        SharedPreferences sp = prefs(context);
        JSONArray queue;
        try {
            queue = new JSONArray(sp.getString(KEY_PENDING_QUEUE, "[]"));
        } catch (JSONException e) {
            queue = new JSONArray();
        }
        sp.edit().remove(KEY_PENDING_QUEUE).apply();
        return queue;
    }

    public static synchronized int getPendingCount(Context context) {
        try {
            return new JSONArray(prefs(context).getString(KEY_PENDING_QUEUE, "[]")).length();
        } catch (JSONException e) {
            return 0;
        }
    }

    public static synchronized void clearPending(Context context) {
        prefs(context).edit().remove(KEY_PENDING_QUEUE).apply();
    }

    public static synchronized void clearAll(Context context) {
        prefs(context).edit().clear().apply();
    }

    public static JSONObject toJson(UpiNotificationParser.ParsedUpiNotification parsed) {
        if (parsed == null) return null;
        try {
            JSONObject obj = new JSONObject();
            obj.put("amount", parsed.amount);
            obj.put("type", parsed.type);
            obj.put("merchant", parsed.merchant);
            obj.put("partyType", parsed.partyType);
            obj.put("upiAppId", parsed.upiAppId);
            obj.put("upiAppLabel", parsed.upiAppLabel);
            obj.put("upiPackage", parsed.upiPackage);
            obj.put("sourceKind", parsed.sourceKind);
            obj.put("timestamp", parsed.timestamp);
            obj.put("fingerprint", parsed.fingerprint);
            obj.put("crossSourceKey", parsed.crossSourceKey);
            return obj;
        } catch (JSONException e) {
            return null;
        }
    }
}
