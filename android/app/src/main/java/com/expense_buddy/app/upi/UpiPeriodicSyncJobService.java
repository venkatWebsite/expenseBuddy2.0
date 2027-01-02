package com.expense_buddy.app.upi;

import android.accounts.Account;
import android.app.job.JobInfo;
import android.app.job.JobParameters;
import android.app.job.JobScheduler;
import android.app.job.JobService;
import android.content.ComponentName;
import android.content.Context;
import com.google.android.gms.auth.api.identity.AuthorizationRequest;
import com.google.android.gms.auth.api.identity.Identity;
import com.google.android.gms.common.api.Scope;
import java.util.Collections;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Battery-friendly 12-hour periodic background sync via Android JobScheduler.
 * - Zero extra manifest permissions (uses BIND_JOB_SERVICE on <service>; no RECEIVE_BOOT_COMPLETED).
 * - Never calls setPersisted(true); rescheduled on app start/config/email-link.
 * - API 24+ safe (no java.time.* or java.util.Base64).
 */
public class UpiPeriodicSyncJobService extends JobService {

    public static final int JOB_ID = 24012;
    public static final long SYNC_INTERVAL_MS = 12L * 60L * 60L * 1000L;
    private static final long LOOKBACK_WINDOW_MS = 24L * 60L * 60L * 1000L;

    private static final ExecutorService SYNC_EXECUTOR = Executors.newSingleThreadExecutor();
    private volatile boolean cancelled = false;

    public static void scheduleOrCancel(Context context) {
        if (context == null) return;
        Context appCtx = context.getApplicationContext();
        try {
            JobScheduler scheduler = (JobScheduler) appCtx.getSystemService(Context.JOB_SCHEDULER_SERVICE);
            if (scheduler == null) return;

            boolean shouldSchedule = UpiStore.isAutoSync12h(appCtx)
                    && (UpiStore.isEnabled(appCtx) || EmailCredentialStore.isLinkedAndVerified(appCtx));
            if (!shouldSchedule) {
                scheduler.cancel(JOB_ID);
                return;
            }
            if (scheduler.getPendingJob(JOB_ID) != null) {
                return;
            }
            ComponentName component = new ComponentName(appCtx, UpiPeriodicSyncJobService.class);
            JobInfo info = new JobInfo.Builder(JOB_ID, component)
                    .setPeriodic(SYNC_INTERVAL_MS)
                    .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
                    .build();
            scheduler.schedule(info);
        } catch (Exception ignored) {
            // Best-effort scheduling on restricted OEM builds
        }
    }

    @Override
    public boolean onStartJob(final JobParameters params) {
        cancelled = false;
        final Context appCtx = getApplicationContext();
        if (!UpiStore.isAutoSync12h(appCtx)) {
            scheduleOrCancel(appCtx);
            return false;
        }

        SYNC_EXECUTOR.execute(() -> {
            if (cancelled) {
                jobFinished(params, false);
                return;
            }

            if (UpiStore.isEnabled(appCtx)) {
                UpiNotificationListenerService.scanActiveNotifications(appCtx);
            }

            final long now = System.currentTimeMillis();
            final long fromStartMs = now - LOOKBACK_WINDOW_MS;
            final String authMode = EmailCredentialStore.getAuthMode(appCtx);

            if (EmailCredentialStore.AUTH_MODE_GMAIL_SSO.equals(authMode)) {
                String email = EmailCredentialStore.getLinkedEmail(appCtx);
                if (email == null) {
                    UpiStore.recordLastAutoSyncAt(appCtx, now);
                    jobFinished(params, false);
                    return;
                }
                try {
                    AuthorizationRequest req = AuthorizationRequest.builder()
                            .setRequestedScopes(Collections.singletonList(new Scope(GmailApiClient.GMAIL_READONLY_SCOPE)))
                            .setAccount(new Account(email, "com.google"))
                            .build();
                    Identity.getAuthorizationClient(appCtx)
                            .authorize(req)
                            .addOnSuccessListener(authResult -> {
                                if (cancelled || authResult == null || authResult.hasResolution()) {
                                    jobFinished(params, false);
                                    return;
                                }
                                final String token = authResult.getAccessToken();
                                if (token == null || token.isEmpty()) {
                                    jobFinished(params, false);
                                    return;
                                }
                                SYNC_EXECUTOR.execute(() -> {
                                    try {
                                        if (!cancelled) {
                                            GmailApiClient.FetchResult fetched =
                                                    GmailApiClient.fetchTransactions(token, fromStartMs, now);
                                            if (fetched.ok) {
                                                enqueueParsedItems(appCtx, fetched.items, now);
                                                EmailCredentialStore.recordSyncResult(appCtx, fetched.items.size(), null);
                                                UpiStore.recordLastAutoSyncAt(appCtx, now);
                                            } else {
                                                EmailCredentialStore.recordSyncResult(appCtx, 0, fetched.error);
                                            }
                                        }
                                    } catch (Exception ignored) {
                                        // Best effort background sync
                                    } finally {
                                        jobFinished(params, false);
                                    }
                                });
                            })
                            .addOnFailureListener(e -> jobFinished(params, false));
                    return;
                } catch (Exception ignored) {
                    jobFinished(params, false);
                    return;
                }
            }

            if (EmailCredentialStore.AUTH_MODE_IMAP.equals(authMode)) {
                try {
                    EmailCredentialStore.StoredCredentials creds = EmailCredentialStore.loadCredentials(appCtx);
                    if (creds != null && !cancelled) {
                        EmailImapClient.FetchResult fetched = EmailImapClient.fetchTransactions(
                                creds.host, creds.port, creds.email, creds.password, fromStartMs, now);
                        enqueueParsedItems(appCtx, fetched.items, now);
                        EmailCredentialStore.recordSyncResult(appCtx, fetched.items.size(), null);
                        UpiStore.recordLastAutoSyncAt(appCtx, now);
                    }
                } catch (Exception e) {
                    String msg = e.getMessage() != null ? e.getMessage() : "Background email sync failed.";
                    EmailCredentialStore.recordSyncResult(appCtx, 0, msg);
                } finally {
                    jobFinished(params, false);
                }
                return;
            }

            UpiStore.recordLastAutoSyncAt(appCtx, now);
            jobFinished(params, false);
        });
        return true;
    }

    private static void enqueueParsedItems(
            Context appCtx, List<UpiNotificationParser.ParsedUpiNotification> items, long now) {
        if (items == null || items.isEmpty()) return;
        boolean trackIncome = UpiStore.isTrackIncome(appCtx);
        for (UpiNotificationParser.ParsedUpiNotification item : items) {
            if (item == null) continue;
            if ("income".equals(item.type) && !trackIncome) continue;
            long eventTs = item.timestamp > 0L ? item.timestamp : now;
            if (!UpiStore.isDuplicateAndRecord(appCtx, item.fingerprint, item.crossSourceKey, item.sourceKind, eventTs)) {
                UpiStore.enqueuePending(appCtx, item);
                UpiTrackerPlugin.emitTransactionIfAttached(item);
            }
        }
    }

    @Override
    public boolean onStopJob(JobParameters params) {
        cancelled = true;
        return false;
    }
}
