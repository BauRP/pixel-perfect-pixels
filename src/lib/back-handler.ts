// Central hardware back-button router (Android / Capacitor).
//
// UI layers (fullscreen viewers, overlays, modals, folder screens) register a
// handler while they are visible. On a hardware back press the MOST RECENTLY
// registered handler runs first; returning `true` means "handled, stop here".
// If nothing handles the press we fall back to browser history, and when the
// history is exhausted the app exits — matching native Android behaviour.

import { useEffect, useRef } from "react";
import { Capacitor } from "@capacitor/core";
import { App } from "@capacitor/app";
import { createRecoverableNativeListener } from "./recoverable-native-listener";
import { afterMeasuredGalleryLayout } from "./gallery-boot-gate";

type Handler = () => boolean | void;

type Entry = { id: number; fn: Handler };

let stack: Entry[] = [];
let seq = 0;
let nativeLifecycleWired = false;
let browserWired = false;

function runStack(): boolean {
  // Iterate from the top of the stack downwards.
  for (let i = stack.length - 1; i >= 0; i--) {
    const entry = stack[i];
    try {
      if (entry.fn() !== false) return true;
    } catch {
      console.warn("[back] handler threw");
      return true;
    }
  }
  return false;
}

// A rejected or lost registration is not a permanently wired Back button.
const subscribeNativeBack = createRecoverableNativeListener<{canGoBack:boolean}>(
  callback => App.addListener("backButton", callback),
  ({canGoBack}) => {
    if (runStack()) return;
    if (canGoBack || window.history.length > 1) {
      window.history.back();
      return;
    }
    void App.exitApp().catch(() => console.warn("[back] exit unavailable"));
  },
  {onFailure: () => console.warn("[back] listener unavailable")},
);

/** Wire the single native listener. Safe to call multiple times. */
export function initBackHandler() {
  if (typeof window === "undefined") return;
  const native = Capacitor.isNativePlatform();
  // The Android bundle may load before Capacitor reports its platform.
  // Do not consume its one lifecycle registration as a browser session.
  if (native || import.meta.env.VITE_CAPACITOR_BUILD === "1") {
    if (native) subscribeNativeBack();
    if (nativeLifecycleWired) return;
    nativeLifecycleWired = true;
    // No polling or duplicate subscription after success. Existing visible
    // lifecycle events recover a rejected or retired bridge registration.
    window.addEventListener("focus", initBackHandler);
    window.addEventListener("pageshow", initBackHandler);
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible") initBackHandler();
    });
  } else {
    if (browserWired) return;
    browserWired = true;
    window.addEventListener("keydown", (e) => {
      if (Capacitor.isNativePlatform() || e.key !== "Escape") return;
      if (runStack()) e.preventDefault();
    });
  }
}

/**
 * Register a back handler while `active` is true.
 * Return `false` from `fn` to let lower layers handle the press.
 */
export function useBackHandler(active: boolean, fn: Handler) {
  const latest = useRef(fn);
  latest.current = fn;
  useEffect(() => {
    if (!active) return;
    initBackHandler();
    // Rerendering an underlying page must not move it above an open dialog.
    const entry: Entry = { id: ++seq, fn: () => latest.current() };
    stack.push(entry);
    return () => { stack = stack.filter((e) => e.id !== entry.id); };
  }, [active]);
}
/** Defer only passive initial home-route registration. */
export function initBackHandlerForRoute(initialNativeGallery: boolean): () => void {
  if (initialNativeGallery) return afterMeasuredGalleryLayout(initBackHandler);
  initBackHandler();
  return () => {};
}
