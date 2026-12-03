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
    const timer = setTimeout(retry.enable, 4500);
    // Retire selected-media access from any native screen, including
    // settings, Safe and the viewer. Visible scans remain route-owned.
    const retireHiddenSelection = () => {
      if (document.visibilityState === "hidden") deviceScan.onVisibilityChanged();
    };
    document.addEventListener("visibilitychange", retireHiddenSelection);
    document.addEventListener("visibilitychange", retry.check);
    window.addEventListener("pageshow", retry.check);
    return () => {
      clearTimeout(timer);
      retry.stop();
      document.removeEventListener("visibilitychange", retireHiddenSelection);
      document.removeEventListener("visibilitychange", retry.check);
      window.removeEventListener("pageshow", retry.check);
    };
  }, []);
  return <RouterProvider router={router} />;
}
