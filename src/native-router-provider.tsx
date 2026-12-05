// Loaded ONLY after the lightweight Android startup surface commits.
// Keep the router and all generated route modules out of the initial
// WebView entry chunk. The website's router/SSR code is untouched.
import { RouterProvider } from "@tanstack/react-router";
import { useLayoutEffect } from "react";
import { getRouter } from "./router";
import { createNativeRouteRetry } from "./lib/native-route-recovery";
import { hasNativeRecoverySurface } from "./lib/native-startup-state";
import { deviceScan } from "./lib/device-scan";

const router = getRouter();

export function NativeRouterProvider() {
  // API29/30 old Chromium occasionally mounts the provider but never
  // commits its asynchronous first child route. One bounded retry refreshes
  // the router without reloading WebView or touching any user files.
  useLayoutEffect(() => {
    console.info("[NovaBoot] router-provider-committed");
    const retry = createNativeRouteRetry(() => ({
      visible: document.visibilityState === "visible",
      hasRoute: !!document.querySelector("[data-nova-route-content]"),
      hasPrivacy: !!document.querySelector("[data-nova-privacy-screen]"),
      hasRecovery: hasNativeRecoverySurface(document),
    }), () => {
      console.warn("[NovaBoot] initial-route-retry-once");
      void router.invalidate().catch(() => {
        console.warn("[NovaBoot] initial-route-retry-failed");
      });
    });
    // A real first route may briefly mount and then transition elsewhere
    // before the deadline. Retire startup retry as soon as it is observed.
    let timer: ReturnType<typeof setTimeout> | undefined;
    const routeObserver = new MutationObserver(checkAndRetire);
    const retire = () => {
      routeObserver.disconnect();
      if (timer !== undefined) clearTimeout(timer);
    };
    function checkAndRetire() { if (retry.check()) retire(); }
    const root = document.getElementById("root");
    if (root) routeObserver.observe(root, {childList:true, subtree:true});
    timer = setTimeout(() => { if (retry.enable()) retire(); }, 4500);
    checkAndRetire();
    // Revalidate a retired grant even on settings, Safe or viewer routes.
    // Ordinary visible scans still belong to the gallery routes.
    const retireHiddenSelection = () => deviceScan.onVisibilityChanged();
    document.addEventListener("visibilitychange", retireHiddenSelection);
    document.addEventListener("visibilitychange", checkAndRetire);
    window.addEventListener("pageshow", checkAndRetire);
    return () => {
      retire();
      retry.stop();
      deviceScan.cancelDeferredRescan();
      document.removeEventListener("visibilitychange", retireHiddenSelection);
      document.removeEventListener("visibilitychange", checkAndRetire);
      window.removeEventListener("pageshow", checkAndRetire);
    };
  }, []);
  return <RouterProvider router={router} />;
}
