package com.expense_buddy.app.upi;

import android.content.Context;
import android.content.Intent;
import android.provider.Settings;
import androidx.core.app.NotificationManagerCompat;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.lang.ref.WeakReference;
import java.util.HashSet;
import java.util.Set;
import org.json.JSONArray;
import org.json.JSONObject;

@CapacitorPlugin(name = "UpiTracker")
public class UpiTrackerPlugin extends Plugin {

    private static WeakReference<UpiTrackerPlugin> activeInstance = new WeakReference<>(null);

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

    @PluginMethod
    public void getStatus(PluginCall call) {
        Context context = getContext();
        JSObject result = new JSObject();
        result.put("supported", true);
        result.put("permissionGranted", isNotificationAccessGranted(context));
        result.put("enabled", UpiStore.isEnabled(context));
        result.put("trackIncome", UpiStore.isTrackIncome(context));
        result.put("trackBankApps", UpiStore.isTrackBankApps(context));
        result.put("trackBankEmails", UpiStore.isTrackBankEmails(context));
        result.put("pendingCount", UpiStore.getPendingCount(context));

        JSArray packages = new JSArray();
        for (String pkg : UpiStore.getEnabledPackages(context)) {
            packages.put(pkg);
        }
        result.put("enabledPackages", packages);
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
        UpiStore.clearAll(getContext());
        JSObject result = new JSObject();
        result.put("ok", true);
        call.resolve(result);
    }
}
