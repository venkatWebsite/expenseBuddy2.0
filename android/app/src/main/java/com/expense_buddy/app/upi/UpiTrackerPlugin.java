package com.expense_buddy.app.upi;

import android.accounts.Account;
import android.accounts.AccountManager;
import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.content.pm.SigningInfo;
import android.net.Uri;
import android.os.Build;
import android.os.PowerManager;
import android.provider.Settings;
import androidx.activity.result.ActivityResult;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.IntentSenderRequest;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.core.app.NotificationManagerCompat;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.gms.auth.api.identity.AuthorizationClient;
import com.google.android.gms.auth.api.identity.AuthorizationRequest;
import com.google.android.gms.auth.api.identity.AuthorizationResult;
import com.google.android.gms.auth.api.identity.ClearTokenRequest;
import com.google.android.gms.auth.api.identity.Identity;
import com.google.android.gms.auth.api.identity.RevokeAccessRequest;
import com.google.android.gms.common.api.ApiException;
import com.google.android.gms.common.api.CommonStatusCodes;
import com.google.android.gms.common.api.Scope;
import java.lang.ref.WeakReference;
import java.net.HttpURLConnection;
import java.security.MessageDigest;
import java.util.Collections;
import java.util.HashSet;
import java.util.LinkedHashSet;
import java.util.List;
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

    private ActivityResultLauncher<IntentSenderRequest> gmailAuthLauncher;

    private final Object pendingLock = new Object();
    private PluginCall pendingGmailCall;
    private String pendingGmailAction;
    private String pendingGmailEmail;
    private long pendingFromStartMs;
    private long pendingToEndMs;
    private boolean pendingIsRetry;
    private long pendingResolutionLaunchAtMs;

    @Override
    public void load() {
        super.load();
        activeInstance = new WeakReference<>(this);
        gmailAuthLauncher = getBridge().registerForActivityResult(
                new ActivityResultContracts.StartIntentSenderForResult(),
                this::handleGmailAuthResolutionResult);
        Context ctx = getContext();
        if (ctx != null) {
            if (isNotificationAccessGranted(ctx)
                    && UpiStore.isEnabled(ctx)
                    && !UpiNotificationListenerService.isListenerConnected()) {
                UpiNotificationListenerService.requestServiceRebind(ctx);
            }
            UpiPeriodicSyncJobService.scheduleOrCancel(ctx);
        }
    }

    @Override
    protected void handleOnDestroy() {
        UpiTrackerPlugin current = activeInstance.get();
        if (current == this) {
            activeInstance.clear();
        }
        synchronized (pendingLock) {
            if (pendingGmailCall != null) {
                JSObject cancelled = new JSObject();
                cancelled.put("ok", false);
                cancelled.put("cancelled", true);
                pendingGmailCall.resolve(cancelled);
                pendingGmailCall = null;
            }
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

    private boolean isBatteryOptimizationIgnored(Context context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) return true;
        try {
            PowerManager pm = (PowerManager) context.getSystemService(Context.POWER_SERVICE);
            return pm != null && pm.isIgnoringBatteryOptimizations(context.getPackageName());
        } catch (Exception ignored) {
            return true;
        }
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

    private JSArray getInstalledSmsApps(Context context) {
        PackageManager pm = context.getPackageManager();
        Set<String> found = new LinkedHashSet<>();
        for (String pkg : UpiAppRegistry.getAllSmsApps().keySet()) {
            if (isPackageInstalled(pm, pkg)) {
                String label = UpiAppRegistry.getSmsAppDisplayName(pkg);
                if (label != null) found.add(label);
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

    @SuppressWarnings("deprecation")
    private String getSigningSha1(Context context) {
        if (context == null) return "";
        try {
            PackageManager pm = context.getPackageManager();
            String pkg = context.getPackageName();
            Signature[] signatures = null;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                PackageInfo info = pm.getPackageInfo(pkg, PackageManager.GET_SIGNING_CERTIFICATES);
                SigningInfo signingInfo = info != null ? info.signingInfo : null;
                if (signingInfo != null) {
                    signatures = signingInfo.hasMultipleSigners()
                            ? signingInfo.getApkContentsSigners()
                            : signingInfo.getSigningCertificateHistory();
                }
            } else {
                PackageInfo info = pm.getPackageInfo(pkg, PackageManager.GET_SIGNATURES);
                if (info != null) {
                    signatures = info.signatures;
                }
            }
            if (signatures == null || signatures.length == 0 || signatures[0] == null) {
                return "";
            }
            MessageDigest md = MessageDigest.getInstance("SHA-1");
            byte[] digest = md.digest(signatures[0].toByteArray());
            StringBuilder sb = new StringBuilder(digest.length * 3);
            for (int i = 0; i < digest.length; i++) {
                if (i > 0) sb.append(':');
                sb.append(String.format(Locale.US, "%02X", digest[i] & 0xff));
            }
            return sb.toString();
        } catch (Exception ignored) {
            return "";
        }
    }

    private String getAppVersionName(Context context) {
        try {
            PackageInfo info = context.getPackageManager().getPackageInfo(context.getPackageName(), 0);
            return info != null && info.versionName != null ? info.versionName : "";
        } catch (Exception ignored) {
            return "";
        }
    }

    @SuppressWarnings("deprecation")
    private long getAppVersionCode(Context context) {
        try {
            PackageInfo info = context.getPackageManager().getPackageInfo(context.getPackageName(), 0);
            if (info == null) return 0L;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                return info.getLongVersionCode();
            }
            return info.versionCode;
        } catch (Exception ignored) {
            return 0L;
        }
    }

    private JSObject buildStatusJs(Context context) {
        JSObject result = new JSObject();
        result.put("supported", true);
        result.put("permissionGranted", isNotificationAccessGranted(context));
        result.put("listenerConnected", UpiNotificationListenerService.isListenerConnected());
        result.put("batteryOptimizationIgnored", isBatteryOptimizationIgnored(context));
        result.put("enabled", UpiStore.isEnabled(context));
        result.put("trackIncome", UpiStore.isTrackIncome(context));
        result.put("trackBankApps", UpiStore.isTrackBankApps(context));
        result.put("trackBankEmails", UpiStore.isTrackBankEmails(context));
        result.put("trackBankSms", UpiStore.isTrackBankSms(context));
        result.put("pendingCount", UpiStore.getPendingCount(context));
        long lastAlertAt = UpiStore.getLastAlertAt(context);
        if (lastAlertAt > 0L) result.put("lastAlertAt", lastAlertAt);
        long lastSeenAt = UpiStore.getLastSeenAt(context);
        if (lastSeenAt > 0L) result.put("lastSeenAt", lastSeenAt);
        String lastSeenApp = UpiStore.getLastSeenApp(context);
        if (lastSeenApp != null && !lastSeenApp.isEmpty()) result.put("lastSeenApp", lastSeenApp);
        String lastDiagStatus = UpiStore.getLastDiagStatus(context);
        if (lastDiagStatus != null && !lastDiagStatus.isEmpty()) result.put("lastDiagStatus", lastDiagStatus);
        String lastDiagSource = UpiStore.getLastDiagSource(context);
        if (lastDiagSource != null && !lastDiagSource.isEmpty()) result.put("lastDiagSource", lastDiagSource);
        long lastDiagAt = UpiStore.getLastDiagAt(context);
        if (lastDiagAt > 0L) result.put("lastDiagAt", lastDiagAt);
        String sha1 = getSigningSha1(context);
        if (!sha1.isEmpty()) result.put("signingSha1", sha1);
        String verName = getAppVersionName(context);
        if (!verName.isEmpty()) result.put("appVersionName", verName);
        long verCode = getAppVersionCode(context);
        if (verCode > 0L) result.put("appVersionCode", verCode);
        result.put("autoSync12h", UpiStore.isAutoSync12h(context));
        long lastAutoSyncAt = UpiStore.getLastAutoSyncAt(context);
        if (lastAutoSyncAt > 0L) result.put("lastAutoSyncAt", lastAutoSyncAt);

        JSArray packages = new JSArray();
        for (String pkg : UpiStore.getEnabledPackages(context)) {
            packages.put(pkg);
        }
        result.put("enabledPackages", packages);
        result.put("installedEmailApps", getInstalledEmailApps(context));
        result.put("installedBankApps", getInstalledBankApps(context));
        result.put("installedSmsApps", getInstalledSmsApps(context));
        result.put("emailLink", emailStatusJs(context));
        return result;
    }

    private JSArray jsonArrayToJsArray(JSONArray queue) {
        JSArray items = new JSArray();
        if (queue == null) return items;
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
        return items;
    }

    @PluginMethod
    public void getStatus(PluginCall call) {
        call.resolve(buildStatusJs(getContext()));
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
    public void openBatteryOptimizationSettings(PluginCall call) {
        Context context = getContext();
        try {
            Intent intent = new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS);
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            context.startActivity(intent);
            JSObject result = new JSObject();
            result.put("opened", true);
            call.resolve(result);
        } catch (Exception ignored) {
            try {
                Intent fallback = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
                fallback.setData(Uri.parse("package:" + context.getPackageName()));
                fallback.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                context.startActivity(fallback);
                JSObject result = new JSObject();
                result.put("opened", true);
                call.resolve(result);
            } catch (Exception e) {
                call.reject("Could not open battery settings", e);
            }
        }
    }

    @PluginMethod
    public void syncNow(PluginCall call) {
        Context context = getContext();
        if (isNotificationAccessGranted(context) && !UpiNotificationListenerService.isListenerConnected()) {
            UpiNotificationListenerService.requestServiceRebind(context);
        }
        int scannedActiveCount = UpiNotificationListenerService.scanActiveNotifications(context);
        JSONArray queue = UpiStore.drainPending(context);
        JSObject result = new JSObject();
        result.put("ok", true);
        result.put("scannedActiveCount", scannedActiveCount);
        result.put("items", jsonArrayToJsArray(queue));
        result.put("status", buildStatusJs(context));
        call.resolve(result);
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
        Boolean trackBankSms = call.getBoolean("trackBankSms");
        if (trackBankSms != null) {
            UpiStore.setTrackBankSms(context, trackBankSms);
        }
        Boolean autoSync12h = call.getBoolean("autoSync12h");
        if (autoSync12h != null) {
            UpiStore.setAutoSync12h(context, autoSync12h);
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
        if (UpiStore.isEnabled(context) && isNotificationAccessGranted(context)) {
            if (!UpiNotificationListenerService.isListenerConnected()) {
                UpiNotificationListenerService.requestServiceRebind(context);
            }
            UpiNotificationListenerService.scanActiveNotifications(context);
        }
        UpiPeriodicSyncJobService.scheduleOrCancel(context);
        call.resolve(buildStatusJs(context));
    }

    @PluginMethod
    public void drainPendingTransactions(PluginCall call) {
        JSONArray queue = UpiStore.drainPending(getContext());
        JSObject result = new JSObject();
        result.put("items", jsonArrayToJsArray(queue));
        call.resolve(result);
    }

    @PluginMethod
    public void clearAllUpiData(PluginCall call) {
        Context context = getContext();
        UpiStore.clearAll(context);
        EmailCredentialStore.clear(context);
        UpiPeriodicSyncJobService.scheduleOrCancel(context);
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

    // ---- Passwordless Google Gmail SSO (AuthorizationClient + gmail.readonly) ----

    @PluginMethod
    public void connectGmailSso(PluginCall call) {
        // Call AuthorizationClient directly so Play Services handles account selection + consent in one step
        startGmailAuthorization(call, "connect", null, 0L, 0L, false);
    }

    private void startGmailAuthorization(
            final PluginCall call,
            final String action,
            final String email,
            final long fromMs,
            final long toMs,
            final boolean isRetry) {
        final Activity activity = getActivity();
        if (activity == null) {
            JSObject err = new JSObject();
            err.put("ok", false);
            err.put("cancelled", false);
            err.put("error", "App activity is not ready. Please try again.");
            call.resolve(err);
            return;
        }

        List<Scope> scopes = Collections.singletonList(new Scope(GmailApiClient.GMAIL_READONLY_SCOPE));
        AuthorizationRequest.Builder reqBuilder = AuthorizationRequest.builder()
                .setRequestedScopes(scopes);
        if (email != null && !email.isEmpty()) {
            reqBuilder.setAccount(new Account(email, "com.google"));
        }

        final AuthorizationClient client = Identity.getAuthorizationClient(activity);
        client.authorize(reqBuilder.build())
                .addOnSuccessListener(authResult -> {
                    if (authResult.hasResolution() && authResult.getPendingIntent() != null) {
                        if (gmailAuthLauncher == null) {
                            JSObject err = new JSObject();
                            err.put("ok", false);
                            err.put("cancelled", false);
                            err.put("error", "Google authorization launcher is unavailable.");
                            call.resolve(err);
                            return;
                        }
                        PluginCall staleCall;
                        synchronized (pendingLock) {
                            staleCall = pendingGmailCall;
                            pendingGmailCall = call;
                            pendingGmailAction = action;
                            pendingGmailEmail = email;
                            pendingFromStartMs = fromMs;
                            pendingToEndMs = toMs;
                            pendingIsRetry = isRetry;
                            pendingResolutionLaunchAtMs = System.currentTimeMillis();
                        }
                        if (staleCall != null && staleCall != call) {
                            JSObject cancelled = new JSObject();
                            cancelled.put("ok", false);
                            cancelled.put("cancelled", true);
                            cancelled.put("error", "Superseded by a newer Google authorization request.");
                            staleCall.resolve(cancelled);
                        }
                        final IntentSenderRequest senderReq = new IntentSenderRequest.Builder(
                                authResult.getPendingIntent().getIntentSender()).build();
                        activity.runOnUiThread(() -> {
                            try {
                                synchronized (pendingLock) {
                                    if (pendingGmailCall == call) {
                                        pendingResolutionLaunchAtMs = System.currentTimeMillis();
                                    }
                                }
                                gmailAuthLauncher.launch(senderReq);
                            } catch (Exception e) {
                                synchronized (pendingLock) {
                                    if (pendingGmailCall == call) pendingGmailCall = null;
                                }
                                JSObject err = new JSObject();
                                err.put("ok", false);
                                err.put("cancelled", false);
                                err.put("error", "Could not launch Google permission prompt.");
                                call.resolve(err);
                            }
                        });
                    } else {
                        final String token = authResult.getAccessToken();
                        if (token == null || token.isEmpty()) {
                            JSObject err = new JSObject();
                            err.put("ok", false);
                            err.put("cancelled", false);
                            err.put("error", "Google did not return a read-only access token.");
                            call.resolve(err);
                            return;
                        }
                        IO_EXECUTOR.execute(() ->
                                executeGmailActionWithToken(call, action, email, token, fromMs, toMs, isRetry));
                    }
                })
                .addOnFailureListener(e -> resolveGmailAuthError(call, e));
    }

    private void handleGmailAuthResolutionResult(ActivityResult result) {
        final PluginCall call;
        final String action;
        final String email;
        final long fromMs;
        final long toMs;
        final boolean isRetry;
        final long launchAtMs;
        synchronized (pendingLock) {
            call = pendingGmailCall;
            action = pendingGmailAction;
            email = pendingGmailEmail;
            fromMs = pendingFromStartMs;
            toMs = pendingToEndMs;
            isRetry = pendingIsRetry;
            launchAtMs = pendingResolutionLaunchAtMs;
            pendingGmailCall = null;
            pendingGmailAction = null;
            pendingGmailEmail = null;
            pendingResolutionLaunchAtMs = 0L;
        }
        if (call == null) return;

        Activity activity = getActivity();
        if (activity == null) {
            JSObject err = new JSObject();
            err.put("ok", false);
            err.put("cancelled", false);
            err.put("error", "App activity closed during authorization.");
            call.resolve(err);
            return;
        }

        // Always inspect result data even if resultCode != RESULT_OK so Play Services ApiException codes aren't hidden
        if (result != null && result.getData() != null) {
            try {
                AuthorizationResult authResult = Identity.getAuthorizationClient(activity)
                        .getAuthorizationResultFromIntent(result.getData());
                if (result.getResultCode() == Activity.RESULT_OK) {
                    final String token = authResult.getAccessToken();
                    if (token == null || token.isEmpty()) {
                        JSObject err = new JSObject();
                        err.put("ok", false);
                        err.put("cancelled", false);
                        err.put("error", "Google authorization did not return an access token.");
                        call.resolve(err);
                        return;
                    }
                    IO_EXECUTOR.execute(() ->
                            executeGmailActionWithToken(call, action, email, token, fromMs, toMs, isRetry));
                    return;
                }
            } catch (ApiException e) {
                resolveGmailAuthError(call, e);
                return;
            } catch (Exception ignored) {
                // Fall through to elapsed-time check below
            }
        }

        long elapsedMs = launchAtMs > 0L ? (System.currentTimeMillis() - launchAtMs) : 9999L;
        if (elapsedMs < 1800L) {
            String sha1 = getSigningSha1(getContext());
            JSObject err = new JSObject();
            err.put("ok", false);
            err.put("cancelled", false);
            err.put("errorCode", "oauth_not_configured");
            if (!sha1.isEmpty()) err.put("signingSha1", sha1);
            err.put("error", "Google closed Gmail authorization immediately (OAuth client / SHA-1 or Gmail API test user is not configured in Google Cloud Console for this build).");
            call.resolve(err);
            return;
        }

        JSObject cancelled = new JSObject();
        cancelled.put("ok", false);
        cancelled.put("cancelled", true);
        cancelled.put("error", "Google Gmail authorization was cancelled.");
        call.resolve(cancelled);
    }

    private void resolveGmailAuthError(PluginCall call, Exception e) {
        JSObject out = new JSObject();
        out.put("ok", false);
        out.put("cancelled", false);
        String sha1 = getSigningSha1(getContext());
        if (e instanceof ApiException) {
            int code = ((ApiException) e).getStatusCode();
            String msg = e.getMessage() == null ? "" : e.getMessage();
            String lowerMsg = msg.toLowerCase(Locale.US);
            if (code == CommonStatusCodes.DEVELOPER_ERROR
                    || code == CommonStatusCodes.CANCELED
                    || lowerMsg.contains("unregistered")
                    || lowerMsg.contains("reauth")
                    || lowerMsg.contains("not authorized")
                    || lowerMsg.contains("developer")) {
                out.put("errorCode", "oauth_not_configured");
                if (!sha1.isEmpty()) out.put("signingSha1", sha1);
                out.put("error", "Google Gmail SSO is not authorized for this build (code " + code + "). Add an Android OAuth client for com.expense_buddy.app with the SHA-1 below, enable Gmail API, and add your Gmail as a Test user in Google Cloud Console.");
                call.resolve(out);
                return;
            }
            out.put("error", "Google authorization failed (code " + code + "). Please try again.");
            call.resolve(out);
            return;
        }
        String safeMsg = e != null && e.getMessage() != null ? e.getMessage() : "unknown error";
        out.put("error", "Could not complete Google Gmail authorization: " + safeMsg);
        call.resolve(out);
    }

    private void clearTokenAndRetry(
            final PluginCall call,
            final String action,
            final String email,
            final String badToken,
            final long fromMs,
            final long toMs) {
        Activity activity = getActivity();
        if (activity == null) {
            JSObject err = new JSObject();
            err.put("ok", false);
            err.put("error", "Gmail authorization expired. Please reconnect with Google.");
            call.resolve(err);
            return;
        }
        ClearTokenRequest clearReq = ClearTokenRequest.builder().setToken(badToken).build();
        Identity.getAuthorizationClient(activity)
                .clearToken(clearReq)
                .addOnCompleteListener(task ->
                        startGmailAuthorization(call, action, email, fromMs, toMs, true));
    }

    private void executeGmailActionWithToken(
            final PluginCall call,
            final String action,
            final String email,
            final String accessToken,
            final long fromMs,
            final long toMs,
            final boolean isRetry) {
        final Context context = getContext().getApplicationContext();
        if ("connect".equals(action)) {
            GmailApiClient.ProfileResult profile = GmailApiClient.verifyProfile(accessToken);
            if (!profile.ok) {
                if (profile.httpStatus == HttpURLConnection.HTTP_UNAUTHORIZED && !isRetry) {
                    clearTokenAndRetry(call, action, email, accessToken, fromMs, toMs);
                    return;
                }
                JSObject err = new JSObject();
                err.put("ok", false);
                err.put("error", profile.error != null ? profile.error : "Could not verify Gmail access.");
                if (profile.httpStatus == HttpURLConnection.HTTP_FORBIDDEN) {
                    err.put("errorCode", "oauth_not_configured");
                }
                call.resolve(err);
                return;
            }
            String resolvedEmail = (profile.emailAddress != null && !profile.emailAddress.isEmpty())
                    ? profile.emailAddress
                    : email;
            EmailCredentialStore.saveVerifiedGmailSso(context, resolvedEmail, profile.totalMessages);
            UpiPeriodicSyncJobService.scheduleOrCancel(context);
            JSObject out = new JSObject();
            out.put("ok", true);
            out.put("totalMessages", profile.totalMessages);
            out.put("status", emailStatusJs(context));
            call.resolve(out);
            return;
        }

        if ("verify".equals(action)) {
            GmailApiClient.ProfileResult profile = GmailApiClient.verifyProfile(accessToken);
            if (!profile.ok) {
                if (profile.httpStatus == HttpURLConnection.HTTP_UNAUTHORIZED && !isRetry) {
                    clearTokenAndRetry(call, action, email, accessToken, fromMs, toMs);
                    return;
                }
                EmailCredentialStore.recordVerifyResult(context, false, profile.error);
                JSObject out = new JSObject();
                out.put("ok", false);
                out.put("error", profile.error != null ? profile.error : "Could not verify Gmail connection.");
                out.put("status", emailStatusJs(context));
                call.resolve(out);
                return;
            }
            EmailCredentialStore.recordVerifyResult(context, true, null);
            JSObject out = new JSObject();
            out.put("ok", true);
            out.put("totalMessages", profile.totalMessages);
            out.put("status", emailStatusJs(context));
            call.resolve(out);
            return;
        }

        // Default: "fetch"
        GmailApiClient.FetchResult fetched = GmailApiClient.fetchTransactions(accessToken, fromMs, toMs);
        if (!fetched.ok) {
            if (fetched.httpStatus == HttpURLConnection.HTTP_UNAUTHORIZED && !isRetry) {
                clearTokenAndRetry(call, action, email, accessToken, fromMs, toMs);
                return;
            }
            EmailCredentialStore.recordSyncResult(context, 0, fetched.error);
            JSObject out = new JSObject();
            out.put("ok", false);
            out.put("error", fetched.error != null ? fetched.error : "Gmail sync failed.");
            out.put("status", emailStatusJs(context));
            call.resolve(out);
            return;
        }

        JSArray items = new JSArray();
        for (UpiNotificationParser.ParsedUpiNotification p : fetched.items) {
            JSONObject obj = UpiStore.toJson(p);
            if (obj != null) {
                try {
                    items.put(JSObject.fromJSONObject(obj));
                } catch (Exception ignored) {
                    // skip malformed item
                }
            }
        }
        EmailCredentialStore.recordSyncResult(context, fetched.items.size(), null);
        UpiStore.recordLastAutoSyncAt(context, System.currentTimeMillis());
        JSObject out = new JSObject();
        out.put("ok", true);
        out.put("scannedInRange", fetched.scannedInRange);
        out.put("verifiedBankCount", fetched.verifiedBankCount);
        out.put("matchedAlerts", fetched.matchedAlerts);
        out.put("items", items);
        out.put("status", emailStatusJs(context));
        call.resolve(out);
    }

    // ---- Email Link Status / Verify / Unlink / Fetch (SSO primary, legacy IMAP compatible) ----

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
                UpiPeriodicSyncJobService.scheduleOrCancel(context);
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
        String authMode = EmailCredentialStore.getAuthMode(context);
        if (EmailCredentialStore.AUTH_MODE_GMAIL_SSO.equals(authMode)) {
            String email = EmailCredentialStore.getLinkedEmail(context);
            if (email == null) {
                JSObject out = new JSObject();
                out.put("ok", false);
                out.put("error", "No Gmail account linked yet.");
                out.put("status", emailStatusJs(context));
                call.resolve(out);
                return;
            }
            startGmailAuthorization(call, "verify", email, 0L, 0L, false);
            return;
        }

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
        final Context context = getContext().getApplicationContext();
        String authMode = EmailCredentialStore.getAuthMode(context);
        String email = EmailCredentialStore.getLinkedEmail(context);

        if (EmailCredentialStore.AUTH_MODE_GMAIL_SSO.equals(authMode) && email != null) {
            Activity activity = getActivity();
            if (activity != null) {
                try {
                    RevokeAccessRequest revokeReq = RevokeAccessRequest.builder()
                            .setAccount(new Account(email, "com.google"))
                            .setScopes(Collections.singletonList(new Scope(GmailApiClient.GMAIL_READONLY_SCOPE)))
                            .build();
                    Identity.getAuthorizationClient(activity)
                            .revokeAccess(revokeReq)
                            .addOnCompleteListener(task -> {
                                EmailCredentialStore.clear(context);
                                UpiPeriodicSyncJobService.scheduleOrCancel(context);
                                JSObject out = new JSObject();
                                out.put("ok", true);
                                out.put("status", emailStatusJs(context));
                                call.resolve(out);
                            });
                    return;
                } catch (Exception ignored) {
                    // Fall through to local wipe
                }
            }
        }

        EmailCredentialStore.clear(context);
        UpiPeriodicSyncJobService.scheduleOrCancel(context);
        JSObject out = new JSObject();
        out.put("ok", true);
        out.put("status", emailStatusJs(context));
        call.resolve(out);
    }

    @PluginMethod
    public void fetchEmailTransactions(PluginCall call) {
        final Context context = getContext().getApplicationContext();
        final long now = System.currentTimeMillis();
        final long fromStartMs = optEpochMs(call, "fromStartMs", now - 86_400_000L);
        final long toEndMs = optEpochMs(call, "toEndMs", now);

        String authMode = EmailCredentialStore.getAuthMode(context);
        if (EmailCredentialStore.AUTH_MODE_GMAIL_SSO.equals(authMode)) {
            String email = EmailCredentialStore.getLinkedEmail(context);
            if (email == null) {
                JSObject out = new JSObject();
                out.put("ok", false);
                out.put("error", "No Gmail account linked. Connect with Google first.");
                out.put("status", emailStatusJs(context));
                call.resolve(out);
                return;
            }
            startGmailAuthorization(call, "fetch", email, fromStartMs, toEndMs, false);
            return;
        }

        IO_EXECUTOR.execute(() -> {
            EmailCredentialStore.StoredCredentials creds = EmailCredentialStore.loadCredentials(context);
            JSObject out = new JSObject();
            if (creds == null) {
                out.put("ok", false);
                out.put("error", "No email account linked. Connect your Gmail first.");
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
