# Google Play Store Listing Kit — Expense Buddy

Use the copy and assets below when creating your listing in **Google Play Console** (`https://play.google.com/console`).

---

## App Details

- **App Name (max 30 chars):** `Expense Buddy`
- **Package Name (`applicationId`):** `com.expense_buddy.app`
- **Default Language:** English (India / United States)
- **Category:** Finance
- **Tags:** Expense Tracker, Budget, Personal Finance
- **Contact Email:** `venkatraman37@gmail.com`
- **Ads:** No, my app does not contain ads
- **Pricing:** Free

---

## Short Description (max 80 chars)

```text
Track daily expenses, set monthly budgets, and view spending insights offline.
```

---

## Full Description (max 4000 chars)

```text
Master your daily finances with Expense Buddy — a clean, fast, and privacy-first personal expense tracker.

Expense Buddy helps you log expenses in seconds, understand where your money goes with visual charts, and stay on top of your monthly budget — all stored safely on your device.

KEY FEATURES
• Quick Expense Logging: Add expenses with amount, category, date, and notes in just a few taps.
• Smart Visual Insights: View category breakdowns and spending trends with clean interactive charts.
• Monthly Budget Tracking: Set a monthly budget and monitor your progress at a glance.
• Custom Categories: Create your own categories with custom icons and colors to match your lifestyle.
• Export Reports: Export your transactions anytime as PDF or CSV files for backups or sharing.
• Offline-First & Private: Your expense data is stored locally on your device — no forced sign-up required.
• Dark & Light Mode: Switch effortlessly between clean light and dark themes.
• Multi-Currency Support: Track spending in ₹ (INR) and other currencies.

Whether you're tracking daily coffee, groceries, travel, or monthly bills, Expense Buddy keeps budgeting simple and stress-free.
```

---

## Graphic Assets

Ready to upload directly from this folder:
- **App Icon (512 × 512 PNG):** `playstore/icon-512x512.png`
- **Feature Graphic (1024 × 500 PNG):** `playstore/feature-graphic-1024x500.png`
- **Phone Screenshots:** Capture 2–4 screenshots directly on your Android phone after installing `expense-buddy-release.apk` (Onboarding, Home, Add Expense, Stats).

---

## Privacy Policy URL

`client/public/privacy-policy.html` is bundled into the web app. Once deployed, use:
`https://<your-deployed-domain>/privacy-policy.html`

---

## Data Safety Form (Suggested Answers)

- **Does your app collect or share any of the required user data types?**
  - If you only use local/offline mode (no Google Sign-In): **No** — all expenses and profile settings stay in local device storage.
  - If you keep the optional **Sign in with Google** button enabled: **Yes** — Personal info (**Name** and **Email address**), collected **only when the user chooses to sign in**, **Optional**, used for **Account management / App functionality**, **not shared** with third parties, encrypted in transit (HTTPS), and users can request deletion via `venkatraman37@gmail.com`.

---

## Automated Future Play Store Uploads (GitHub Actions)

Once you've created the app and uploaded your **first** `.aab` manually in Play Console, add these repository secrets in **GitHub → Settings → Secrets and variables → Actions** to enable automatic uploads on every release:

1. `ANDROID_KEYSTORE_BASE64` — base64-encoded permanent upload keystore
2. `ANDROID_KEYSTORE_PASSWORD`
3. `ANDROID_KEY_ALIAS`
4. `ANDROID_KEY_PASSWORD`
5. `GOOGLE_PLAY_SERVICE_ACCOUNT_JSON` — service account JSON key linked in **Play Console → Users and permissions** with release permissions for `com.expense_buddy.app`

When `GOOGLE_PLAY_SERVICE_ACCOUNT_JSON` is set, `.github/workflows/android-build.yml` automatically uploads `expense-buddy-release.aab` to the **internal** testing track on Google Play.
