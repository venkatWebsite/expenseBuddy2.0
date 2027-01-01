package com.expense_buddy.app.upi;

import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.Map;

/**
 * Immutable allowlist of dedicated Indian UPI payment apps supported for optional,
 * 100% on-device payment alert parsing. SMS and personal chat apps are intentionally
 * excluded to comply with Google Play policy and protect user privacy.
 */
public final class UpiAppRegistry {

    public static final class UpiAppInfo {
        public final String id;
        public final String label;
        public final String packageName;

        public UpiAppInfo(String id, String label, String packageName) {
            this.id = id;
            this.label = label;
            this.packageName = packageName;
        }
    }

    public static final String AMAZON_PACKAGE = "in.amazon.mShop.android.shopping";

    private static final Map<String, UpiAppInfo> BY_PACKAGE;

    static {
        Map<String, UpiAppInfo> map = new LinkedHashMap<>();
        register(map, "google_pay", "Google Pay", "com.google.android.apps.nbu.paisa.user");
        register(map, "phonepe", "PhonePe", "com.phonepe.app");
        register(map, "paytm", "Paytm", "net.one97.paytm");
        register(map, "bhim", "BHIM", "in.org.npci.upiapp");
        register(map, "cred", "CRED", "com.dreamplug.androidapp");
        register(map, "amazon_pay", "Amazon Pay", AMAZON_PACKAGE);
        register(map, "navi", "Navi", "com.naviapp");
        register(map, "super_money", "Super.money", "money.super.payments");
        register(map, "mobikwik", "MobiKwik", "com.mobikwik_new");
        register(map, "jupiter", "Jupiter", "money.jupiter");
        register(map, "fi_money", "Fi Money", "com.epifi.paisa");
        register(map, "slice", "Slice", "indwin.c3.shareapp");
        register(map, "fampay", "FamApp", "com.fampay.in");
        BY_PACKAGE = Collections.unmodifiableMap(map);
    }

    private static void register(Map<String, UpiAppInfo> map, String id, String label, String pkg) {
        map.put(pkg, new UpiAppInfo(id, label, pkg));
    }

    private UpiAppRegistry() {}

    public static UpiAppInfo getByPackage(String packageName) {
        if (packageName == null) return null;
        return BY_PACKAGE.get(packageName);
    }

    public static boolean isAllowlisted(String packageName) {
        return getByPackage(packageName) != null;
    }

    public static Map<String, UpiAppInfo> getAll() {
        return BY_PACKAGE;
    }
}
