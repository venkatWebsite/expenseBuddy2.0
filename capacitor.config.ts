import type { CapacitorConfig } from "@capacitor/cli";

const config: CapacitorConfig = {
  appId: "com.expensebuddy.app",
  appName: "Expense Buddy",
  webDir: "dist/public",
  server: {
    androidScheme: "https",
  },
  android: {
    buildOptions: {
      keystorePath: "release-key.keystore",
      keystoreAlias: "expensebuddy",
    },
  },
};

export default config;
