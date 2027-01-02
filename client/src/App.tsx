import { useEffect, useState } from "react";
import { Switch, Route, Redirect, useLocation } from "wouter";
import { Capacitor } from "@capacitor/core";
import { App as CapApp } from "@capacitor/app";
import { queryClient } from "./lib/queryClient";
import { QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { Toaster as SonnerToaster, toast } from "sonner";
import NotFound from "@/pages/not-found";
import Home from "@/pages/home";
import AddExpense from "@/pages/add-expense";
import Stats from "@/pages/stats";
import Profile from "@/pages/profile";
import Onboarding from "@/pages/onboarding";
import { getProfile } from "@/lib/storage";
import {
  ANDROID_AUTH_CALLBACK_PREFIX,
  getAuthErrorMessage,
  handleAndroidAuthCallback,
} from "@/lib/auth";
import { startNativeUpiListeners } from "@/lib/upi-bridge";
import { startUpiAutoSyncScheduler } from "@/lib/upi-sync";
import { useMobileInputAutoFocus } from "@/hooks/use-mobile-input-focus";

function ProtectedRoute({ component: Component, ...rest }: any) {
  const profile = getProfile();
  if (!profile) return <Redirect to="/welcome" />;
  return <Component {...rest} />;
}

function NativeBridgeListeners() {
  const [location, setLocation] = useLocation();

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    return startNativeUpiListeners();
  }, []);

  useEffect(() => {
    return startUpiAutoSyncScheduler();
  }, []);

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;

    const urlListenerPromise = CapApp.addListener("appUrlOpen", async ({ url }) => {
      if (!url || !url.startsWith(ANDROID_AUTH_CALLBACK_PREFIX)) return;
      const result = await handleAndroidAuthCallback(url);
      if (result.ok) {
        toast.success("Signed in with Google!");
        setLocation("/");
      } else {
        const msg =
          getAuthErrorMessage(result.error ?? null) ||
          "Google Sign-In failed. Please try again.";
        toast.error(msg);
        setLocation("/welcome");
      }
    });

    const backListenerPromise = CapApp.addListener("backButton", () => {
      if (location === "/" || location === "/welcome") {
        CapApp.exitApp();
      } else {
        setLocation("/");
      }
    });

    return () => {
      urlListenerPromise.then((handle) => handle.remove());
      backListenerPromise.then((handle) => handle.remove());
    };
  }, [location, setLocation]);

  return null;
}

function Router() {
  return (
    <>
      <NativeBridgeListeners />
      <Switch>
        <Route path="/welcome" component={Onboarding} />
        <Route path="/">
          {(params) => <ProtectedRoute component={Home} {...params} />}
        </Route>
        <Route path="/add/:id?">
          {(params) => <ProtectedRoute component={AddExpense} {...params} />}
        </Route>
        <Route path="/stats">
          {(params) => <ProtectedRoute component={Stats} {...params} />}
        </Route>
        <Route path="/profile">
          {(params) => <ProtectedRoute component={Profile} {...params} />}
        </Route>
        <Route component={NotFound} />
      </Switch>
    </>
  );
}

function useDocumentDarkMode() {
  const [isDark, setIsDark] = useState(() =>
    document.documentElement.classList.contains("dark"),
  );

  useEffect(() => {
    const observer = new MutationObserver(() => {
      setIsDark(document.documentElement.classList.contains("dark"));
    });
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class"],
    });
    return () => observer.disconnect();
  }, []);

  return isDark;
}

function App() {
  const isDark = useDocumentDarkMode();
  useMobileInputAutoFocus();

  return (
    <QueryClientProvider client={queryClient}>
      <Toaster />
      <SonnerToaster
        position="top-center"
        theme={isDark ? "dark" : "light"}
        offset={{ top: "calc(env(safe-area-inset-top) + 12px)" }}
        mobileOffset={{ top: "calc(env(safe-area-inset-top) + 12px)" }}
        richColors
        closeButton
      />
      <Router />
    </QueryClientProvider>
  );
}

export default App;
