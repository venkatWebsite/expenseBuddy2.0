package com.expense_buddy.app.upi;

import android.content.Context;
import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Hardware-backed Android Keystore (AES-256-GCM) credential store for linked IMAP App Passwords.
 * Stored inside MODE_PRIVATE SharedPreferences with android:allowBackup="false".
 * Passwords are NEVER returned to JavaScript or logged.
 */
public final class EmailCredentialStore {

    private static final String PREFS_NAME = "expense_buddy_email_sync_prefs";
    private static final String KEYSTORE_PROVIDER = "AndroidKeyStore";
    private static final String KEY_ALIAS = "expense_buddy_imap_key_v1";

    private static final String KEY_EMAIL = "email";
    private static final String KEY_HOST = "host";
    private static final String KEY_PORT = "port";
    private static final String KEY_PROVIDER = "provider";
    private static final String KEY_AUTH_MODE = "auth_mode";
    private static final String KEY_TOTAL_MESSAGES = "total_messages";
    private static final String KEY_ENC_PASS = "enc_pass";
    private static final String KEY_IV = "iv";
    private static final String KEY_VERIFIED = "verified";
    private static final String KEY_VERIFIED_AT = "verified_at";
    private static final String KEY_LAST_SYNC_AT = "last_sync_at";
    private static final String KEY_LAST_SYNC_COUNT = "last_sync_count";
    private static final String KEY_LAST_ERROR = "last_error";

    public static final String AUTH_MODE_GMAIL_SSO = "gmail_sso";
    public static final String AUTH_MODE_IMAP = "imap";

    public static final class StoredCredentials {
        public final String email;
        public final String host;
        public final int port;
        public final String provider;
        public final String password;

        public StoredCredentials(String email, String host, int port, String provider, String password) {
            this.email = email;
            this.host = host;
            this.port = port;
            this.provider = provider;
            this.password = password;
        }
    }

    private EmailCredentialStore() {}

    private static SharedPreferences prefs(Context context) {
        return context.getApplicationContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
    }

    private static SecretKey getOrCreateKey() throws Exception {
        KeyStore ks = KeyStore.getInstance(KEYSTORE_PROVIDER);
        ks.load(null);
        if (ks.containsAlias(KEY_ALIAS)) {
            KeyStore.Entry entry = ks.getEntry(KEY_ALIAS, null);
            if (entry instanceof KeyStore.SecretKeyEntry) {
                return ((KeyStore.SecretKeyEntry) entry).getSecretKey();
            }
        }
        KeyGenerator kg = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, KEYSTORE_PROVIDER);
        KeyGenParameterSpec spec = new KeyGenParameterSpec.Builder(
                KEY_ALIAS,
                KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .build();
        kg.init(spec);
        return kg.generateKey();
    }

    public static synchronized void saveVerifiedGmailSso(Context context, String email, int totalMessages) {
        long now = System.currentTimeMillis();
        prefs(context).edit()
                .putString(KEY_EMAIL, email == null ? "" : email.trim())
                .putString(KEY_PROVIDER, "gmail")
                .putString(KEY_AUTH_MODE, AUTH_MODE_GMAIL_SSO)
                .putInt(KEY_TOTAL_MESSAGES, Math.max(0, totalMessages))
                .putBoolean(KEY_VERIFIED, true)
                .putLong(KEY_VERIFIED_AT, now)
                .remove(KEY_ENC_PASS)
                .remove(KEY_IV)
                .remove(KEY_HOST)
                .remove(KEY_PORT)
                .remove(KEY_LAST_ERROR)
                .apply();
    }

    public static synchronized String getAuthMode(Context context) {
        SharedPreferences sp = prefs(context);
        String explicit = sp.getString(KEY_AUTH_MODE, null);
        if (explicit != null && !explicit.isEmpty()) return explicit;
        if (sp.getString(KEY_ENC_PASS, null) != null) return AUTH_MODE_IMAP;
        return null;
    }

    public static synchronized String getLinkedEmail(Context context) {
        String email = prefs(context).getString(KEY_EMAIL, null);
        return email == null || email.trim().isEmpty() ? null : email.trim();
    }

    public static synchronized void saveVerified(
            Context context, String email, String host, int port, String provider, String password)
            throws Exception {
        SecretKey key = getOrCreateKey();
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.ENCRYPT_MODE, key);
        byte[] iv = cipher.getIV();
        byte[] ciphertext = cipher.doFinal(password.getBytes(StandardCharsets.UTF_8));

        long now = System.currentTimeMillis();
        prefs(context).edit()
                .putString(KEY_EMAIL, email.trim())
                .putString(KEY_HOST, host.trim().toLowerCase(java.util.Locale.US))
                .putInt(KEY_PORT, port)
                .putString(KEY_PROVIDER, provider == null ? "custom" : provider)
                .putString(KEY_AUTH_MODE, AUTH_MODE_IMAP)
                .putString(KEY_ENC_PASS, Base64.encodeToString(ciphertext, Base64.NO_WRAP))
                .putString(KEY_IV, Base64.encodeToString(iv, Base64.NO_WRAP))
                .putBoolean(KEY_VERIFIED, true)
                .putLong(KEY_VERIFIED_AT, now)
                .remove(KEY_LAST_ERROR)
                .apply();
    }

    public static synchronized StoredCredentials loadCredentials(Context context) {
        SharedPreferences sp = prefs(context);
        String email = sp.getString(KEY_EMAIL, null);
        String host = sp.getString(KEY_HOST, null);
        int port = sp.getInt(KEY_PORT, EmailImapClient.IMAP_TLS_PORT);
        String provider = sp.getString(KEY_PROVIDER, "custom");
        String encPass = sp.getString(KEY_ENC_PASS, null);
        String ivStr = sp.getString(KEY_IV, null);
        if (email == null || host == null || encPass == null || ivStr == null) {
            return null;
        }
        try {
            SecretKey key = getOrCreateKey();
            byte[] iv = Base64.decode(ivStr, Base64.NO_WRAP);
            byte[] ciphertext = Base64.decode(encPass, Base64.NO_WRAP);
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.DECRYPT_MODE, key, new GCMParameterSpec(128, iv));
            String pass = new String(cipher.doFinal(ciphertext), StandardCharsets.UTF_8);
            return new StoredCredentials(email, host, port, provider, pass);
        } catch (Exception e) {
            recordVerifyResult(context, false, "Stored credentials could not be decrypted. Please re-link.");
            return null;
        }
    }

    public static synchronized void recordVerifyResult(Context context, boolean ok, String error) {
        SharedPreferences.Editor editor = prefs(context).edit().putBoolean(KEY_VERIFIED, ok);
        if (ok) {
            editor.putLong(KEY_VERIFIED_AT, System.currentTimeMillis());
            editor.remove(KEY_LAST_ERROR);
        } else {
            editor.putString(KEY_LAST_ERROR, error == null ? "Verification failed" : error);
        }
        editor.apply();
    }

    public static synchronized void recordSyncResult(Context context, int count, String error) {
        SharedPreferences.Editor editor = prefs(context).edit();
        if (error == null) {
            editor.putLong(KEY_LAST_SYNC_AT, System.currentTimeMillis());
            editor.putInt(KEY_LAST_SYNC_COUNT, count);
            editor.putBoolean(KEY_VERIFIED, true);
            editor.remove(KEY_LAST_ERROR);
        } else {
            editor.putString(KEY_LAST_ERROR, error);
        }
        editor.apply();
    }

    public static synchronized JSONObject getStatusJson(Context context) {
        SharedPreferences sp = prefs(context);
        String email = sp.getString(KEY_EMAIL, null);
        String authMode = getAuthMode(context);
        boolean isSsoLinked = AUTH_MODE_GMAIL_SSO.equals(authMode) && email != null && !email.isEmpty();
        boolean isImapLinked = email != null && !email.isEmpty() && sp.getString(KEY_ENC_PASS, null) != null;
        boolean linked = isSsoLinked || isImapLinked;
        JSONObject obj = new JSONObject();
        try {
            obj.put("linked", linked);
            obj.put("verified", linked && sp.getBoolean(KEY_VERIFIED, false));
            if (linked) {
                obj.put("email", email);
                obj.put("provider", sp.getString(KEY_PROVIDER, "custom"));
                obj.put("authMode", isSsoLinked ? AUTH_MODE_GMAIL_SSO : AUTH_MODE_IMAP);
                if (!isSsoLinked) {
                    obj.put("host", sp.getString(KEY_HOST, ""));
                    obj.put("port", sp.getInt(KEY_PORT, EmailImapClient.IMAP_TLS_PORT));
                }
                if (sp.contains(KEY_TOTAL_MESSAGES)) {
                    obj.put("totalMessages", sp.getInt(KEY_TOTAL_MESSAGES, 0));
                }
            }
            long verifiedAt = sp.getLong(KEY_VERIFIED_AT, 0L);
            if (verifiedAt > 0L) obj.put("verifiedAt", verifiedAt);
            long lastSyncAt = sp.getLong(KEY_LAST_SYNC_AT, 0L);
            if (lastSyncAt > 0L) obj.put("lastSyncAt", lastSyncAt);
            if (sp.contains(KEY_LAST_SYNC_COUNT)) obj.put("lastSyncCount", sp.getInt(KEY_LAST_SYNC_COUNT, 0));
            String err = sp.getString(KEY_LAST_ERROR, null);
            if (err != null && !err.isEmpty()) obj.put("lastError", err);
        } catch (JSONException ignored) {
            // minimal object returned
        }
        return obj;
    }

    public static synchronized boolean isLinkedAndVerified(Context context) {
        SharedPreferences sp = prefs(context);
        String email = sp.getString(KEY_EMAIL, null);
        String authMode = getAuthMode(context);
        boolean isSsoLinked = AUTH_MODE_GMAIL_SSO.equals(authMode) && email != null && !email.isEmpty();
        boolean isImapLinked = email != null && !email.isEmpty() && sp.getString(KEY_ENC_PASS, null) != null;
        return (isSsoLinked || isImapLinked) && sp.getBoolean(KEY_VERIFIED, false);
    }

    public static synchronized void clear(Context context) {
        prefs(context).edit().clear().apply();
    }
}
