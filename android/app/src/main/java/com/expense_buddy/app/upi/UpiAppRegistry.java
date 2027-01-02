package com.expense_buddy.app.upi;

import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.Map;
import java.util.Set;

/**
 * Immutable allowlists of:
 * 1) 13 dedicated Indian UPI payment apps (top 3 enabled by default: Google Pay, PhonePe, Paytm).
 * 2) 14 major Indian banking apps (strictly opt-in fallback for RBI <= ₹500 rules).
 * 3) 4 major email clients (strictly opt-in, bank-sender filtered in memory only; personal emails
 *    are dropped immediately without storage or logging).
 *
 * SMS and personal chat apps are intentionally excluded to comply with Google Play policy and
 * protect user privacy.
 */
public final class UpiAppRegistry {

    public static final class UpiAppInfo {
        public final String id;
        public final String label;
        public final String packageName;
        public final String sourceKind; // "upi_app", "bank_app", or "bank_email"

        public UpiAppInfo(String id, String label, String packageName) {
            this(id, label, packageName, "upi_app");
        }

        public UpiAppInfo(String id, String label, String packageName, String sourceKind) {
            this.id = id;
            this.label = label;
            this.packageName = packageName;
            this.sourceKind = sourceKind;
        }
    }

    public static final String AMAZON_PACKAGE = "in.amazon.mShop.android.shopping";

    private static final Map<String, UpiAppInfo> BY_PACKAGE;
    private static final Set<String> DEFAULT_PACKAGES;
    private static final Map<String, UpiAppInfo> BANK_APPS_BY_PACKAGE;
    private static final Map<String, UpiAppInfo> EMAIL_APPS_BY_PACKAGE;

    static {
        Map<String, UpiAppInfo> upi = new LinkedHashMap<>();
        registerUpi(upi, "google_pay", "Google Pay", "com.google.android.apps.nbu.paisa.user");
        registerUpi(upi, "phonepe", "PhonePe", "com.phonepe.app");
        registerUpi(upi, "paytm", "Paytm", "net.one97.paytm");
        registerUpi(upi, "bhim", "BHIM", "in.org.npci.upiapp");
        registerUpi(upi, "cred", "CRED", "com.dreamplug.androidapp");
        registerUpi(upi, "amazon_pay", "Amazon Pay", AMAZON_PACKAGE);
        registerUpi(upi, "navi", "Navi", "com.naviapp");
        registerUpi(upi, "super_money", "Super.money", "money.super.payments");
        registerUpi(upi, "mobikwik", "MobiKwik", "com.mobikwik_new");
        registerUpi(upi, "jupiter", "Jupiter", "money.jupiter");
        registerUpi(upi, "fi_money", "Fi Money", "com.epifi.paisa");
        registerUpi(upi, "slice", "Slice", "indwin.c3.shareapp");
        registerUpi(upi, "fampay", "FamApp", "com.fampay.in");
        BY_PACKAGE = Collections.unmodifiableMap(upi);

        Set<String> defaults = new LinkedHashSet<>();
        defaults.add("com.google.android.apps.nbu.paisa.user");
        defaults.add("com.phonepe.app");
        defaults.add("net.one97.paytm");
        DEFAULT_PACKAGES = Collections.unmodifiableSet(defaults);

        Map<String, UpiAppInfo> banks = new LinkedHashMap<>();
        registerBank(banks, "HDFC Bank", "com.hdfcbank.android.now");
        registerBank(banks, "HDFC Bank", "com.snapwork.hdfc");
        registerBank(banks, "HDFC PayZapp", "com.enstage.wibmo.hdfc");
        registerBank(banks, "ICICI Bank", "com.csam.icici.bank.imobile");
        registerBank(banks, "SBI", "com.sbi.lotusintouch");
        registerBank(banks, "SBI", "com.sbi.SBIFreedomPlus");
        registerBank(banks, "BHIM SBI Pay", "com.sbi.upi");
        registerBank(banks, "Axis Bank", "com.axis.mobile");
        registerBank(banks, "Axis Pay", "com.upi.axispay");
        registerBank(banks, "Kotak Bank", "com.kotak.bank.mobile");
        registerBank(banks, "Kotak 811", "com.kotak811mobilebankingapp.instantsavingsupiscanandpayrecharge");
        registerBank(banks, "Kotak Bank", "com.msf.kbank.mobile");
        registerBank(banks, "IDFC FIRST Bank", "com.idfcfirstbank.optimus");
        registerBank(banks, "IndusInd Bank", "com.indusind.indie");
        registerBank(banks, "Canara Bank", "com.canarabank.mobility");
        registerBank(banks, "Bank of Baroda", "com.bankofbaroda.bobworlddmb");
        registerBank(banks, "Bank of Baroda", "com.bankofbaroda.mconnect");
        registerBank(banks, "PNB", "com.Version1");
        registerBank(banks, "Federal Bank", "com.fedmobile");
        registerBank(banks, "YES Bank", "in.irisbyyes.app");
        registerBank(banks, "AU Bank", "com.ausmallfinancebank.amb");
        registerBank(banks, "RBL Bank", "com.rblbank.mobank");
        BANK_APPS_BY_PACKAGE = Collections.unmodifiableMap(banks);

        Map<String, UpiAppInfo> email = new LinkedHashMap<>();
        registerEmail(email, "com.google.android.gm");
        registerEmail(email, "com.microsoft.office.outlook");
        registerEmail(email, "com.samsung.android.email.provider");
        registerEmail(email, "com.yahoo.mobile.client.android.mail");
        EMAIL_APPS_BY_PACKAGE = Collections.unmodifiableMap(email);
    }

    private static void registerUpi(Map<String, UpiAppInfo> map, String id, String label, String pkg) {
        map.put(pkg, new UpiAppInfo(id, label, pkg, "upi_app"));
    }

    private static void registerBank(Map<String, UpiAppInfo> map, String label, String pkg) {
        map.put(pkg, new UpiAppInfo("bank_app", label, pkg, "bank_app"));
    }

    private static void registerEmail(Map<String, UpiAppInfo> map, String pkg) {
        map.put(pkg, new UpiAppInfo("bank_email", "Bank Email", pkg, "bank_email"));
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

    public static Set<String> getDefaultPackages() {
        return DEFAULT_PACKAGES;
    }

    public static UpiAppInfo getBankAppByPackage(String packageName) {
        if (packageName == null) return null;
        return BANK_APPS_BY_PACKAGE.get(packageName);
    }

    public static boolean isBankApp(String packageName) {
        return getBankAppByPackage(packageName) != null;
    }

    public static Map<String, UpiAppInfo> getAllBankApps() {
        return BANK_APPS_BY_PACKAGE;
    }

    public static UpiAppInfo getEmailAppByPackage(String packageName) {
        if (packageName == null) return null;
        return EMAIL_APPS_BY_PACKAGE.get(packageName);
    }

    public static String getEmailClientDisplayName(String packageName) {
        if ("com.google.android.gm".equals(packageName)) return "Gmail";
        if ("com.microsoft.office.outlook".equals(packageName)) return "Outlook";
        if ("com.samsung.android.email.provider".equals(packageName)) return "Samsung Email";
        if ("com.yahoo.mobile.client.android.mail".equals(packageName)) return "Yahoo Mail";
        return null;
    }

    public static boolean isEmailApp(String packageName) {
        return getEmailAppByPackage(packageName) != null;
    }

    public static Map<String, UpiAppInfo> getAllEmailApps() {
        return EMAIL_APPS_BY_PACKAGE;
    }

    public static UpiAppInfo getAnyByPackage(String packageName) {
        if (packageName == null) return null;
        UpiAppInfo upi = BY_PACKAGE.get(packageName);
        if (upi != null) return upi;
        UpiAppInfo bank = BANK_APPS_BY_PACKAGE.get(packageName);
        if (bank != null) return bank;
        return EMAIL_APPS_BY_PACKAGE.get(packageName);
    }
}
