package com.expense_buddy.app.upi;

import android.accounts.AccountManager;
import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.provider.Settings;
import androidx.activity.result.ActivityResult;
import androidx.core.app.NotificationManagerCompat;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.lang.ref.WeakReference;
import java.util.HashSet;
import java.util.LinkedHashSet;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONArray;
import org.json.JSONObject;

@CapacitorPlugin(name = "UpiTracker")
public class UpiTrackerPlugin extends Plugin {

    private static WeakReference<UpiTrackerPlugin> activeInstance = new WeakReference<>(null);
    private static final ExecutorService IO_EXECUTOR = Executors.newCachedThreadPool();

    @Override
    public void load() {
        super.load();
        activeInstance = new WeakReference<>(this);
    }

    @Override
    protected void handleOnDestroy() {
        UpiTrackerPlugin current = activeInstance.get();
        if (current == this) {
            activeInstance.clear();
        }
        super.handleOnDestroy();
    }

    static void emitTransactionIfAttached(UpiNotificationParser.ParsedUpiNotification parsed) {
        UpiTrackerPlugin plugin = activeInstance.get();
        if (plugin == null || parsed == null) return;
        JSONObject json = UpiStore.toJson(parsed);
        if (json == null) return;
        try {
            JSObject event = JSObject.fromJSONObject(json);
            plugin.notifyListeners("upiTransactionDetected", event, true);
        } catch (Exception ignored) {
            // Item remains safely queued in UpiStore for next drain
        }
    }

    private boolean isNotificationAccessGranted(Context context) {
        Set<String> enabledPackages = NotificationManagerCompat.getEnabledListenerPackages(context);
        return enabledPackages != null && enabledPackages.contains(context.getPackageName());
    }

    private boolean isPackageInstalled(PackageManager pm, String packageName) {
        try {
            pm.getPackageInfo(packageName, 0);
            return true;
        } catch (Exception ignored) {
            return false;
        }
    }

    private JSArray getInstalledEmailApps(Context context) {
        PackageManager pm = context.getPackageManager();
        Set<String> found = new LinkedHashSet<>();
        for (String pkg : UpiAppRegistry.getAllEmailApps().keySet()) {
            if (isPackageInstalled(pm, pkg)) {
                String label = UpiAppRegistry.getEmailClientDisplayName(pkg);
                if (label != null) found.add(label);
            }
        }
        JSArray arr = new JSArray();
        for (String label : found) arr.put(label);
        return arr;
    }

    private JSArray getInstalledBankApps(Context context) {
        PackageManager pm = context.getPackageManager();
        Set<String> found = new LinkedHashSet<>();
        for (Map.Entry<String, UpiAppRegistry.UpiAppInfo> entry : UpiAppRegistry.getAllBankApps().entrySet()) {
            if (isPackageInstalled(pm, entry.getKey())) {
                found.add(entry.getValue().label);
            }
        }
        JSArray arr = new JSArray();
        for (String label : found) arr.put(label);
        return arr;
    }

    private static long optEpochMs(PluginCall call, String key, long fallback) {
        Object raw = call.getData().opt(key);
        if (raw instanceof Number) {
            return ((Number) raw).longValue();
        }
        if (raw instanceof String) {
            try {
                return Long.parseLong(((String) raw).trim());
            } catch (NumberFormatException ignored) {
                return fallback;
            }
        }
        return fallback;
    }

    private static String deriveDisplayNameFromEmail(String email) {
        if (email == null || !email.contains("@")) return "User";
        String local = email.substring(0, email.indexOf('@'))
                .replaceAll("[._\\-]+", " ")
                .replaceAll("\\d+$", "")
                .trim();
        if (local.isEmpty()) return "User";
        String[] parts = local.split("\\s+");
        StringBuilder sb = new StringBuilder();
        for (String p : parts) {
            if (p.isEmpty()) continue;
            if (sb.length() > 0) sb.append(' ');
            sb.append(Character.toUpperCase(p.charAt(0)));
            if (p.length() > 1) sb.append(p.substring(1).toLowerCase(Locale.US));
        }
        return sb.length() > 0 ? sb.toString() : "User";
    }

    private JSObject emailStatusJs(Context context) {
        JSONObject status = EmailCredentialStore.getStatusJson(context);
        try {
            return JSObject.fromJSONObject(status);
        } catch (Exception e) {
            JSObject fallback = new JSObject();
            fallback.put("linked", false);
            fallback.put("verified", false);
            return fallback;
        }
    }

    @PluginMethod
    public void getStatus(PluginCall call) {
        Context context = getContext();
        JSObject result = new JSObject();
        result.put("supported", true);
        result.put("permissionGranted", isNotificationAccessGranted(context));
        result.put("listenerConnected", UpiNotificationListenerService.isListenerConnected());
        result.put("enabled", UpiStore.isEnabled(context));
        result.put("trackIncome", UpiStore.isTrackIncome(context));
        result.put("trackBankApps", UpiStore.isTrackBankApps(context));
        result.put("trackBankEmails", UpiStore.isTrackBankEmails(context));
        result.put("pendingCount", UpiStore.getPendingCount(context));
        long lastAlertAt = UpiStore.getLastAlertAt(context);
        if (lastAlertAt > 0L) result.put("lastAlertAt", lastAlertAt);

        JSArray packages = new JSArray();
        for (String pkg : UpiStore.getEnabledPackages(context)) {
            packages.put(pkg);
        }
        result.put("enabledPackages", packages);
        result.put("installedEmailApps", getInstalledEmailApps(context));
        result.put("installedBankApps", getInstalledBankApps(context));
        result.put("emailLink", emailStatusJs(context));
        call.resolve(result);
    }

    @PluginMethod
    public void openNotificationAccessSettings(PluginCall call) {
        try {
            Intent intent = new Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS);
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
            JSObject result = new JSObject();
            result.put("opened", true);
            call.resolve(result);
        } catch (Exception e) {
            call.reject("Could not open Notification Access settings", e);
        }
    }

    @PluginMethod
    public void setConfig(PluginCall call) {
        Context context = getContext();
        Boolean enabled = call.getBoolean("enabled");
        if (enabled != null) {
            UpiStore.setEnabled(context, enabled);
        }
        Boolean trackIncome = call.getBoolean("trackIncome");
        if (trackIncome != null) {
            UpiStore.setTrackIncome(context, trackIncome);
        }
        Boolean trackBankApps = call.getBoolean("trackBankApps");
        if (trackBankApps != null) {
            UpiStore.setTrackBankApps(context, trackBankApps);
        }
        Boolean trackBankEmails = call.getBoolean("trackBankEmails");
        if (trackBankEmails != null) {
            UpiStore.setTrackBankEmails(context, trackBankEmails);
        }
        JSArray packagesArg = call.getArray("enabledPackages");
        if (packagesArg != null) {
            Set<String> allowed = new HashSet<>();
            for (int i = 0; i < packagesArg.length(); i++) {
                String pkg = packagesArg.optString(i, null);
                if (pkg != null && UpiAppRegistry.isAllowlisted(pkg)) {
                    allowed.add(pkg);
                }
            }
            UpiStore.setEnabledPackages(context, allowed);
        }
        getStatus(call);
    }

    @PluginMethod
    public void drainPendingTransactions(PluginCall call) {
        JSONArray queue = UpiStore.drainPending(getContext());
        JSArray items = new JSArray();
        for (int i = 0; i < queue.length(); i++) {
            JSONObject obj = queue.optJSONObject(i);
            if (obj != null) {
                try {
                    items.put(JSObject.fromJSONObject(obj));
                } catch (Exception ignored) {
                    // skip malformed entry
                }
            }
        }
        JSObject result = new JSObject();
        result.put("items", items);
        call.resolve(result);
    }

    @PluginMethod
    public void clearAllUpiData(PluginCall call) {
        Context context = getContext();
        UpiStore.clearAll(context);
        EmailCredentialStore.clear(context);
        JSObject result = new JSObject();
        result.put("ok", true);
        call.resolve(result);
    }

    // ---- Native Zero-Backend Android Google Account Picker ----

    @PluginMethod
    public void pickGoogleAccount(PluginCall call) {
        try {
            Intent intent = AccountManager.newChooseAccountIntent(
                    null,
                    null,
                    new String[] { "com.google" },
                    null,
                    null,
                    null,
                    null);
            startActivityForResult(call, intent, "handleGoogleAccountPicked");
        } catch (Exception e) {
            JSObject res = new JSObject();
            res.put("ok", false);
            res.put("cancelled", false);
            res.put("error", "Could not open Google account picker on this device.");
            call.resolve(res);
        }
    }

    @ActivityCallback
    private void handleGoogleAccountPicked(PluginCall call, ActivityResult result) {
        if (call == null) return;
        JSObject res = new JSObject();
        if (result == null || result.getResultCode() != Activity.RESULT_OK || result.getData() == null) {
            res.put("ok", false);
            res.put("cancelled", true);
            call.resolve(res);
            return;
        }
        String email = result.getData().getStringExtra(AccountManager.KEY_ACCOUNT_NAME);
        if (email == null || email.trim().isEmpty()) {
            res.put("ok", false);
            res.put("cancelled", true);
            call.resolve(res);
            return;
        }
        String cleanEmail = email.trim();
        res.put("ok", true);
        res.put("email", cleanEmail);
        res.put("displayName", deriveDisplayNameFromEmail(cleanEmail));
        call.resolve(res);
    }

    // ---- On-Device Read-Only IMAP Email Sync (Keystore AES-256-GCM) ----

    @PluginMethod
    public void getEmailLinkStatus(PluginCall call) {
        call.resolve(emailStatusJs(getContext()));
    }

    @PluginMethod
    public void linkEmailAccount(PluginCall call) {
        final String email = call.getString("email", "");
        final String host = call.getString("host", "");
        final Integer portVal = call.getInt("port", EmailImapClient.IMAP_TLS_PORT);
        final int port = portVal == null ? EmailImapClient.IMAP_TLS_PORT : portVal;
        final String provider = call.getString("provider", "custom");
        final String password = call.getString("password", "");
        final Context context = getContext().getApplicationContext();

        if (email == null || email.trim().isEmpty()
                || host == null || host.trim().isEmpty()
                || password == null || password.isEmpty()) {
            JSObject err = new JSObject();
            err.put("ok", false);
            err.put("error", "Email, IMAP host, and App Password are required.");
            call.resolve(err);
            return;
        }

        final String normalizedPass = EmailImapClient.normalizePassword(password, host);
        IO_EXECUTOR.execute(() -> {
            EmailImapClient.VerifyResult verify = EmailImapClient.verifyAccount(host, port, email.trim(), normalizedPass);
            JSObject out = new JSObject();
            if (!verify.ok) {
                out.put("ok", false);
                out.put("error", verify.error != null ? verify.error : "Could not verify email account.");
                call.resolve(out);
                return;
            }
            try {
                EmailCredentialStore.saveVerified(context, email.trim(), host.trim(), port, provider, normalizedPass);
                out.put("ok", true);
                out.put("totalMessages", verify.totalMessages);
                out.put("status", emailStatusJs(context));
            } catch (Exception e) {
                out.put("ok", false);
                out.put("error", "Connected, but failed to encrypt credentials on device.");
            }
            call.resolve(out);
        });
    }

    @PluginMethod
    public void verifyEmailConnection(PluginCall call) {
        final Context context = getContext().getApplicationContext();
        IO_EXECUTOR.execute(() -> {
            EmailCredentialStore.StoredCredentials creds = EmailCredentialStore.loadCredentials(context);
            JSObject out = new JSObject();
            if (creds == null) {
                out.put("ok", false);
                out.put("error", "No email account linked yet.");
                out.put("status", emailStatusJs(context));
                call.resolve(out);
                return;
            }
            EmailImapClient.VerifyResult verify =
                    EmailImapClient.verifyAccount(creds.host, creds.port, creds.email, creds.password);
            EmailCredentialStore.recordVerifyResult(context, verify.ok, verify.error);
            out.put("ok", verify.ok);
            out.put("totalMessages", verify.totalMessages);
            if (!verify.ok) out.put("error", verify.error);
            out.put("status", emailStatusJs(context));
            call.resolve(out);
        });
    }

    @PluginMethod
    public void unlinkEmailAccount(PluginCall call) {
        EmailCredentialStore.clear(getContext());
        JSObject out = new JSObject();
        out.put("ok", true);
        out.put("status", emailStatusJs(getContext()));
        call.resolve(out);
    }

    @PluginMethod
    public void fetchEmailTransactions(PluginCall call) {
        final Context context = getContext().getApplicationContext();
        final long now = System.currentTimeMillis();
        final long fromStartMs = optEpochMs(call, "fromStartMs", now - 86_400_000L);
        final long toEndMs = optEpochMs(call, "toEndMs", now);

        IO_EXECUTOR.execute(() -> {
            EmailCredentialStore.StoredCredentials creds = EmailCredentialStore.loadCredentials(context);
            JSObject out = new JSObject();
            if (creds == null) {
                out.put("ok", false);
                out.put("error", "No email account linked. Link your email first.");
                out.put("status", emailStatusJs(context));
                call.resolve(out);
                return;
            }
            try {
                EmailImapClient.FetchResult fetched = EmailImapClient.fetchTransactions(
                        creds.host, creds.port, creds.email, creds.password, fromStartMs, toEndMs);
                JSArray items = new JSArray();
                for (UpiNotificationParser.ParsedUpiNotification p : fetched.items) {
                    JSONObject obj = UpiStore.toJson(p);
                    if (obj != null) {
                        items.put(JSObject.fromJSONObject(obj));
                    }
                }
                EmailCredentialStore.recordSyncResult(context, fetched.items.size(), null);
                out.put("ok", true);
                out.put("scannedInRange", fetched.scannedInRange);
                out.put("matchedAlerts", fetched.matchedAlerts);
                out.put("items", items);
                out.put("status", emailStatusJs(context));
            } catch (Exception e) {
                String msg = e.getMessage() != null ? e.getMessage() : "Email sync failed.";
                EmailCredentialStore.recordSyncResult(context, 0, msg);
                out.put("ok", false);
                out.put("error", msg);
                out.put("status", emailStatusJs(context));
            }
            call.resolve(out);
        });
    }
}
