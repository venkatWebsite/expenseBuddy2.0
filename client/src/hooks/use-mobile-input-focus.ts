import { useEffect } from "react";
import { Capacitor } from "@capacitor/core";

const NON_TEXT_INPUT_TYPES = new Set([
  "checkbox",
  "radio",
  "file",
  "button",
  "submit",
  "reset",
  "range",
  "color",
  "hidden",
  "image",
]);

function isEditableField(el: Element | null): el is HTMLElement {
  if (!el || !(el instanceof HTMLElement)) return false;
  if (el.tagName === "TEXTAREA" || el.tagName === "SELECT") return true;
  if (el.isContentEditable) return true;
  if (el.tagName === "INPUT") {
    const type = ((el as HTMLInputElement).type || "text").toLowerCase();
    return !NON_TEXT_INPUT_TYPES.has(type);
  }
  return false;
}

function isMobileContext(): boolean {
  if (typeof window === "undefined") return false;
  if (Capacitor.isNativePlatform()) return true;
  if (typeof window.matchMedia === "function" && window.matchMedia("(pointer: coarse)").matches) {
    return true;
  }
  return window.innerWidth < 768;
}

function scrollEditableIntoView(el: HTMLElement) {
  try {
    el.scrollIntoView({ behavior: "smooth", block: "center", inline: "nearest" });
  } catch {
    try {
      el.scrollIntoView(true);
    } catch {
      // ignore on unsupported engines
    }
  }
}

export function useMobileInputAutoFocus() {
  useEffect(() => {
    if (typeof window === "undefined" || typeof document === "undefined") return;

    const timers = new Set<number>();
    const schedule = (fn: () => void, ms: number) => {
      const id = window.setTimeout(() => {
        timers.delete(id);
        fn();
      }, ms);
      timers.add(id);
    };

    let rafId: number | null = null;

    const handleFocusIn = (e: FocusEvent) => {
      const target = e.target instanceof Element ? e.target : null;
      if (!isEditableField(target)) return;

      if (isMobileContext()) {
        document.documentElement.classList.add("keyboard-open");
      }

      if (rafId !== null) window.cancelAnimationFrame(rafId);
      rafId = window.requestAnimationFrame(() => {
        rafId = null;
        if (document.activeElement === target) {
          scrollEditableIntoView(target);
        }
      });
      schedule(() => {
        if (document.activeElement === target) {
          scrollEditableIntoView(target);
        }
      }, 260);
    };

    const handleFocusOut = () => {
      schedule(() => {
        if (!isEditableField(document.activeElement)) {
          document.documentElement.classList.remove("keyboard-open");
        }
      }, 120);
    };

    const handleViewportResize = () => {
      const vv = window.visualViewport;
      if (!vv) return;
      const keyboardUp = window.innerHeight - vv.height > 100;
      if (keyboardUp) {
        document.documentElement.classList.add("keyboard-open");
        if (isEditableField(document.activeElement)) {
          scrollEditableIntoView(document.activeElement);
        }
      } else if (!isEditableField(document.activeElement)) {
        document.documentElement.classList.remove("keyboard-open");
      }
    };

    document.addEventListener("focusin", handleFocusIn, true);
    document.addEventListener("focusout", handleFocusOut, true);
    window.visualViewport?.addEventListener("resize", handleViewportResize);

    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      timers.forEach((id) => window.clearTimeout(id));
      timers.clear();
      document.removeEventListener("focusin", handleFocusIn, true);
      document.removeEventListener("focusout", handleFocusOut, true);
      window.visualViewport?.removeEventListener("resize", handleViewportResize);
      document.documentElement.classList.remove("keyboard-open");
    };
  }, []);
}
