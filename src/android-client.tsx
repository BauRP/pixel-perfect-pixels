// Only the Android standalone client uses this entry.
// The website keeps TanStack Start SSR unchanged.
import "./polyfills";
import "./styles.css";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import { Component, useLayoutEffect, useState, type ErrorInfo, type ReactNode } from "react";
import { createNativeRouterLoad, NativeFirstPaintRouter, usesDirectNativeRouterMount } from "./components/NativeFirstPaintRouter";
import { initSystemInsets } from "./lib/system-insets";
import { applyLegacyTextRaster } from "./lib/legacy-text-raster";
import { nativeStartupState, shouldShowBlockingBootOverlay, shouldOfferLayoutRetry, hasNativeRecoverySurface, recordNativeBootPhase, createBootOverlayPublisher, hasStartupMarkerMutation, claimNativeStartupRoot, markNativeStartupMonitorArmed, retireNativeParserRecovery } from "./lib/native-startup-state";

// A lightweight phase marker lets native regression reports identify where
// startup stalled. It contains no photo, account, or other user information.
const boot = (phase: string) => {
  recordNativeBootPhase(document.documentElement, phase);
  console.info("[NovaBoot] " + phase);
};

/**
 * TanStack route errors may occur during React's asynchronous render, long
 * after createRoot().render() returned. A surrounding try/catch does not
 * capture those errors. Show a real, accessible offline recovery component
 * rather than leaving a permanently black WebView.
 */
class NativeStartupBoundary extends Component<
  { children: ReactNode }, { failed: boolean }
> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(_error: Error, _info: ErrorInfo) {
    // Never log exception messages that might include a private filename.
    // A committed React error boundary is itself a real replacement
    // recovery surface, even if the startup monitor failed before arming.
    const mount = document.getElementById("root");
    if (mount?.querySelector("[data-nova-react-recovery]")) {
      retireNativeParserRecovery(mount);
    }
    boot("react-render-error");
    console.error("[NovaBoot] React render failed");
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div role="alert" data-nova-react-recovery
        style={{
          minHeight: "80vh", padding: "72px 24px 40px",
          background: "#101116", color: "#f5f5f7",
          display: "flex", alignItems: "center", justifyContent: "center",
          flexDirection: "column", textAlign: "center",
          fontFamily: "system-ui, sans-serif",
        }}>
        <h1 style={{ fontSize: 24 }}>Nova Gallery</h1>
        <p>The gallery could not finish opening. Your files are unchanged.</p>
        <button type="button" onClick={() => window.location.reload()}
          style={{ minHeight: 48, padding: "10px 20px", color: "white",
            background: "#2563eb", border: 0, borderRadius: 12 }}>
          Retry gallery
        </button>
      </div>
    );
  }
}

function NativeReactCommitMarker() {
  useLayoutEffect(() => boot("react-root-committed"), []);
  return null;
}

/**
 * Root-independent startup surface. React can commit while TanStack Router
 * indefinitely waits for an initial child route on Android 10/13. Until
 * a real route (or privacy page) has rendered, show an accessible loading
 * state and, after a bounded delay, a manual retry. No images or vault data
 * are touched, and this component does not certify gallery readiness.
 */
function NativeRouterBootMonitor() {
  const [status, setStatus] = useState<import("./lib/native-startup-state").BootOverlay>("quiet");
  // Arm the recovery monitor during the initial DOM commit as well.
  // A stalled passive-effect scheduler must not leave the only recovery
  // deadlines unregistered while the placeholder is already visible.
  useLayoutEffect(() => {
    let alive = true;
    let lastReason = "";
    let routeReported = false;
    let recoveryDeadlineReached = false;
    let loadingDeadlineReached = false;
    // Do not enqueue React updates for an unchanged invisible overlay in
    // the initial synchronous commit or in startup MutationObserver calls.
    const overlay = createBootOverlayPublisher(setStatus);
    const inspect = () => nativeStartupState({
      isPrivacy: !!document.querySelector("[data-nova-privacy-screen]"),
      isErrorRecovery: hasNativeRecoverySurface(document),
      hasGalleryContent: !!document.querySelector("[data-nova-route-content]"),
      hasShell: !!document.querySelector("[data-app-shell]"),
      hasBottomTabs: !!document.querySelector("[data-bottom-nav]"),
      layoutPhase: document.documentElement.dataset.novaBootPhase ?? "",
    });
    const check = () => {
      if (!alive) return;
      const state = inspect();
      // A route-loading Promise is not proof that any UI is painted.
      // Report true route completion only when its React DOM is present.
      if (!routeReported && document.querySelector("[data-nova-route-content]")) {
        routeReported = true;
        console.info("[NovaBoot] router-load-resolved");
      }
      if (state !== lastReason) {
        console.info("[NovaBoot] state-" + state);
        lastReason = state;
      }
      // If the loading overlay appeared before the async child route, remove
      // it as soon as there is a real gallery shell, even if native
      // WindowInsets are still pending. Otherwise the overlay stays opaque
      // and the OS compositor check reports a black screen.
      if (state !== "ready" && state !== "error-recovery") {
        // The pure policy keeps layout recovery nonblocking. Only a real
        // overlay transition is published to React.
        overlay.update(state, recoveryDeadlineReached, loadingDeadlineReached);
        return;
      }
      // Preserve AppShell's authoritative "gallery-layout-ready" marker:
      // overwriting it with "route-visible" made later health checks regress.
      console.info("[NovaBoot] " + (state === "error-recovery" ? "recovery-visible" : "route-visible"));
      overlay.update(state, recoveryDeadlineReached, loadingDeadlineReached);
      observer.disconnect();
      rootObserver.disconnect();
      clearTimeout(showLoading);
      clearTimeout(showRecovery);
    };
    // While native acknowledgement is pending, the gallery may already
    // populate thousands of thumbnails. Only startup surface changes can
    // change this monitor's decision; do not re-query the DOM for each tile.
    const observer = new MutationObserver(records => {
      if (hasStartupMarkerMutation(records)) check();
    });
    const mount = document.getElementById("root");
    if (mount) observer.observe(mount, { childList: true, subtree: true });
    // AppShell sets this marker after Android geometry and tabs are verified.
    // The marker is not a DOM child mutation, so listen explicitly as well.
    const rootObserver = new MutationObserver(check);
    rootObserver.observe(document.documentElement, {
      attributes: true, attributeFilter: ["data-nova-boot-phase"],
    });
    const showLoading = setTimeout(() => {
      if (!alive) return;
      loadingDeadlineReached = true;
      check();
    }, 1800);
    const showRecovery = setTimeout(() => {
      if (!alive) return;
      recoveryDeadlineReached = true;
      const snapshot = inspect();
      if (shouldOfferLayoutRetry(snapshot)) {
        console.warn("[NovaBoot] native-layout-timeout");
        // A visible route must never be replaced by an opaque screen.
        overlay.update(snapshot, recoveryDeadlineReached, loadingDeadlineReached);
      } else if (shouldShowBlockingBootOverlay(snapshot)) {
        console.warn("[NovaBoot] startup-timeout=" + snapshot);
        boot("router-route-timeout");
        overlay.update(snapshot, recoveryDeadlineReached, loadingDeadlineReached);
      }
    }, 14000);
    // Only transfer parser recovery after both observers and deadlines
    // are actually installed, not merely when createRoot is called.
    if (mount) markNativeStartupMonitorArmed(mount);
    check();
    return () => {
      alive = false;
      observer.disconnect();
      rootObserver.disconnect();
      clearTimeout(showLoading);
      clearTimeout(showRecovery);
    };
  }, []);
  if (status === "quiet" || status === "ready") return null;
  if (status === "layout-recovery") {
    return (
      <div data-nova-layout-recovery role="alert"
        style={{
          position: "fixed", zIndex: 80, top: "calc(12px + env(safe-area-inset-top, 0px))",
          left: 12, right: 12, padding: 12, borderRadius: 12,
          background: "#202532", color: "#ffffff", textAlign: "center",
          fontFamily: "system-ui, sans-serif", boxShadow: "0 2px 12px #0008",
        }}>
        <span>Gallery layout did not finish loading.</span>
        <button type="button" onClick={() => window.location.reload()}
          style={{ marginLeft: 12, minHeight: 44, padding: "8px 12px",
            border: 0, borderRadius: 8, color: "white", background: "#2563eb" }}>
          Retry
        </button>
      </div>
    );
  }
  return (
    <div data-nova-router-boot-monitor role="status" aria-live="polite"
      style={{
        position: "fixed", inset: 0, zIndex: 80,
        background: "#101116", color: "#f5f5f7",
        display: "flex", alignItems: "center", justifyContent: "center",
        textAlign: "center", flexDirection: "column", gap: 16,
        padding: "calc(32px + env(safe-area-inset-top, 0px)) 24px calc(32px + env(safe-area-inset-bottom, 0px))",
        fontFamily: "system-ui, sans-serif",
      }}>
      <strong style={{ fontSize: 24 }}>Nova Gallery</strong>
      <span>{status === "loading" ? "Opening gallery…" :
        "The gallery is not responding. Your photos and Safe are unchanged."}</span>
      {status === "recovery" && (
        <button type="button" onClick={() => window.location.reload()}
          style={{ minHeight: 48, border: 0, borderRadius: 12, padding: "10px 22px",
            background: "#2563eb", color: "#ffffff", fontSize: 16 }}>
          Retry opening gallery
        </button>
      )}
    </div>
  );
}
// Preserve the independent parser recovery until React actually takes ownership.
function reportBootstrapFailure() {
  const mount = document.getElementById("root");
  mount?.removeAttribute("data-nova-react-owned");
  mount?.removeAttribute("data-nova-monitor-armed");
  boot("react-mount-error");
  console.error("[NovaBoot] React client bootstrap failed");
}

boot("entry-loaded");
try {
  applyLegacyTextRaster(document.documentElement, navigator.userAgent);
  const mount = document.getElementById("root");
  if (!mount) throw new Error("Nova Android: #root is missing");
  const routerLoad = createNativeRouterLoad();
  const mountReact = (content: ReactNode) => {
    claimNativeStartupRoot(mount);
    boot("react-render-scheduled");
    // One synchronous initial commit remains necessary on old Chromium.
    // RouterProvider exclusively owns route navigation in either path.
    flushSync(() => {
      createRoot(mount).render(
        <NativeStartupBoundary>
          <NativeReactCommitMarker />
          <NativeRouterBootMonitor />
          {content}
        </NativeStartupBoundary>,
      );
    });
    boot("react-initial-flush-finished");
  };
  const startInsets = () => {
    // Preserve the early, single-flight measured insets request; do not
    // require its reply before starting the local module request.
    try { initSystemInsets(); }
    catch { console.warn("[NovaBoot] early-insets-unavailable"); }
  };

  if (usesDirectNativeRouterMount(navigator.userAgent)) {
    // Matrix382: the local router and measured native layout reached Android
    // while the old React placeholder remained on screen and JS stopped
    // replying. On the affected WebViews, let the parser own the loading
    // surface until the module is available. The first React tree is the
    // actual router, not an intermediate tree synchronously replaced later.
    // Parser and native recovery remain active during the asynchronous load.
    console.info("[NovaBoot] direct-native-router-mount");
    void routerLoad.result.then(({ NativeRouterProvider }) => {
      boot("router-created");
      mountReact(<NativeRouterProvider />);
    }).catch(() => {
      reportBootstrapFailure();
      // Independent parser recovery handles this sanitized rejection.
      throw new Error("Nova Android: local router startup failed");
    });
    startInsets();
  } else {
    // Preserve the known modern and unaffected-OS startup behavior.
    mountReact(<NativeFirstPaintRouter routerLoad={routerLoad.result}
      onRouterLoaded={() => boot("router-created")} />);
    startInsets();
  }
  routerLoad.start();
} catch (error) {
  reportBootstrapFailure();
  throw error;
}
