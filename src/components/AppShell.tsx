import { useEffect, useLayoutEffect, type ReactNode } from "react";
import { BottomNav } from "./BottomNav";
import { useApplyTheme } from "@/lib/theme";
import { applyDocumentDirection, ensureLangResolved, useLang } from "@/lib/i18n";
import { Capacitor } from "@capacitor/core";
import { useVault } from "@/lib/vault-store";
import { cssColorToHex } from "@/lib/css-color";
import { initSystemInsets, ensureSystemInsetsForLayout, updateSystemBarAppearance, signalGalleryUiReady, isSystemWindowAvailable } from "@/lib/system-insets";
import { shouldRefreshLayoutInsets, assessGalleryLayout, type GalleryLayoutEvidence } from "@/lib/gallery-geometry";
import { createLayoutSignalPublisher } from "@/lib/layout-signal";
import { afterNativeFirstPaint, afterInitialLayoutCommit } from "@/lib/native-first-paint";
import { clearGalleryLayoutReadiness, reconcileGalleryLayoutReadiness, hasRouteMarkerMutation, hasRemovedRouteMarker } from "@/lib/native-startup-state";
import { createSystemBarRefresh, runCurrentSystemBarCommands } from "@/lib/single-flight-refresh";

/**
 * First launch after install: detect the device locale, map it to one of the
 * supported languages (English when unsupported) and persist it. Later
 * launches simply reuse the stored preference. The active language is also
 * mirrored onto <html lang>; structural direction remains left-to-right.
 */
function useResolvedLanguage() {
  const [lang] = useLang();
  // One effect only: resolving and mirroring must not race, otherwise a stale
  // `lang` from the first render can overwrite the just-detected language.
  useEffect(() => {
    const resolved = ensureLangResolved();
    applyDocumentDirection(resolved);
  }, [lang]);
}

/**
 * System status bar: the native WebView draws edge-to-edge. The app frame
 * uses live Android WindowInsetsCompat (plus CSS env on newer WebViews)
 * to keep all interactive content outside the actual system bars and cutouts.
 * The icon colour contrasts with the currently selected theme.
 * The plugin is loaded lazily so the web build never touches it.
 */
// Serialize optional native appearance commands and read the latest theme
// when a queued refresh begins. Mandatory startup geometry runs first.
function maySyncSystemBars() {
  return Capacitor.isNativePlatform() && document.visibilityState !== "hidden" &&
    !!document.querySelector("[data-app-shell]") &&
    (import.meta.env.VITE_CAPACITOR_BUILD !== "1" ||
      document.documentElement.dataset.novaBootPhase === "gallery-layout-ready");
}
const syncSystemStatusBar = createSystemBarRefresh(async () => {
  if (!maySyncSystemBars()) return;
  try {
    await updateSystemBarAppearance(document.documentElement.classList.contains("light"));
  } catch { console.warn("[system-bars] appearance unavailable"); }
}, async () => {
  if (!maySyncSystemBars()) return;
  try {
    const { StatusBar, Style } = await import("@capacitor/status-bar");
    if (!maySyncSystemBars()) return;
    const light = document.documentElement.classList.contains("light");
    const bg = cssColorToHex(
      getComputedStyle(document.documentElement).getPropertyValue("--color-background").trim(),
      light ? "#f9fafb" : "#000000",
    );
    // Android edge-to-edge can reject the legacy background colour command.
    // Failure of that optional command must not skip navigation icon contrast.
    const current = () => maySyncSystemBars() &&
      document.documentElement.classList.contains("light") === light;
    await runCurrentSystemBarCommands(current, [
      () => StatusBar.setStyle({ style: light ? Style.Light : Style.Dark }),
      () => /^#[0-9a-f]{6}$/i.test(bg) ? StatusBar.setBackgroundColor({ color: bg }) : Promise.resolve(),
      () => StatusBar.show(),
    ]);
    // If the theme changed during an optional call, its late status style
    // may now be stale. The queued latest refresh will restore both bars.
  } catch { console.warn("[status-bar] unavailable"); }
});
function useSystemStatusBar() {
  const theme = useVault((s) => s.theme);
  useEffect(() => {
    if (import.meta.env.VITE_CAPACITOR_BUILD !== "1" && !Capacitor.isNativePlatform()) return;
    const refresh = () => {
      // Android bridge injection may finish after the first React effect.
      // Reuse the existing lifecycle and layout-ready events; no polling.
      if (!Capacitor.isNativePlatform() || document.visibilityState === "hidden") return;
      initSystemInsets();
      syncSystemStatusBar();
    };
    const frame = requestAnimationFrame(refresh);
    const observer = new MutationObserver(refresh);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    document.addEventListener("nova-gallery-layout-ready", refresh);
    window.addEventListener("focus", refresh);
    window.addEventListener("pageshow", refresh);
    const onVisible = () => {
      if (document.visibilityState === "visible") refresh();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      document.removeEventListener("nova-gallery-layout-ready", refresh);
      window.removeEventListener("focus", refresh);
      window.removeEventListener("pageshow", refresh);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [theme]);
}

export function AppShell({
  children, persistentRoot = false,
}: { children: ReactNode; persistentRoot?: boolean }) {
  // Android's root owns the actual system-safe frame. Per-route wrappers
  // are reduced to content markers, never nested fixed viewports/scrollbars.
  // The web build is unchanged and continues using its per-route AppShell.
  if (import.meta.env.VITE_CAPACITOR_BUILD === "1" && !persistentRoot) {
    return <div data-nova-route-content style={{ minWidth: 0 }}>{children}</div>;
  }
  return <MeasuredAppFrame>{children}</MeasuredAppFrame>;
}

// Native layout measurements must not wait for GPU paint: on some old
// Chromium WebViews passive effects stall even after the DOM is committed.
// Keep regular passive effects for the SSR/web application.
const useNativeLayoutEffect =
  import.meta.env.VITE_CAPACITOR_BUILD === "1" ? useLayoutEffect : useEffect;

function MeasuredAppFrame({ children }: { children: ReactNode }) {
  useApplyTheme();
  useResolvedLanguage();
  useSystemStatusBar();
  useNativeLayoutEffect(() => {
    const nativeFrame = import.meta.env.VITE_CAPACITOR_BUILD === "1";
    // Privacy or error recovery can unmount the persistent native shell.
    // A new shell must never inherit an earlier frame's acknowledgement.
    if (nativeFrame) clearGalleryLayoutReadiness(document.documentElement);
    ensureSystemInsetsForLayout();
    // Real DOM geometry travels through the existing native plugin.
    // Old Chromium evaluateJavascript callbacks can stall even if UI mounted.
    let cancelPaintOpportunity: (() => void) | undefined;
    let pendingRetry: ReturnType<typeof setTimeout> | undefined;
    let insetRetryCount = 0;
    let lastReportedIssue = "";
    let disposed = false;
    let initialAckRechecked = false;
    // Keep the first native call outside the React commit on the affected
    // legacy path. All reports share the same admission, not just the direct
    // initial call. No measured evidence is cached across the task boundary.
    const deferInitialReport = nativeFrame && document.documentElement.dataset.novaStartupPath === "direct";
    let initialReportBlocked = deferInitialReport;
    let cancelInitialReport: (() => void) | undefined;
    let insetsWereReady = document.documentElement.dataset.novaInsetsReady === "true";
    const publishLayout = createLayoutSignalPublisher(signalGalleryUiReady, 10_000,
      () => Date.now(), (acknowledgedSignal) => {
        if (disposed || (nativeFrame && !isSystemWindowAvailable())) return;
        // Matrix321: native accepted all 13 API29 layouts, but only one
        // JS route-ready marker followed. On the first real OK callback,
        // measure CURRENT DOM once without waiting for another rAF/timer.
        // The old signature alone never certifies changed geometry.
        if (nativeFrame && !initialAckRechecked && acknowledgedSignal.layoutIssue === "OK") {
          initialAckRechecked = true;
          console.info("[NovaBoot] layout-ack-js");
          report();
        } else schedule();
      }, 5_000, () => schedule());
    // Independently timed geometry reports cannot be starved by resize,
    // mutation or inset events. On older WebViews those events can arrive
    // faster than requestAnimationFrame (and reset the debounced timer).
    // Stop after a bounded number of checks or immediately on a safe layout.
    let watchdog: ReturnType<typeof setInterval> | undefined;
    let watchdogChecks = 0;
    const MAX_WATCHDOG_CHECKS = 30;
    const MAX_INSET_RETRIES = 8;
    const report = () => {
      if (disposed || initialReportBlocked || (nativeFrame && !isSystemWindowAvailable())) return;
      const shell = document.querySelector("[data-app-shell]");
      const nav = document.querySelector("[data-bottom-nav]");
      const content = document.querySelector("[data-app-content]");
      const routed = document.querySelector("[data-nova-route-content]");
      const box = nav?.getBoundingClientRect();
      const links = nav
        ? Array.from(nav.querySelectorAll("a")).map(a => a.getBoundingClientRect())
        : [];
      const css = nav ? getComputedStyle(nav) : null;
      const root = document.documentElement;
      // Even if the frame/tabs are not measurable, report the *reason*.
      // Previously an early return made every Android 10/13 failure look
      // identical ("NO_REACT_SHELL") and hid missing/zero-size controls.
      const values: GalleryLayoutEvidence = {
        viewportWidth: window.innerWidth, viewportHeight: window.innerHeight,
        navBottom: box?.bottom ?? -1, navWidth: box?.width ?? 0,
        navHeight: box?.height ?? 0,
        navInnerBottom: (box?.bottom ?? -1) - (parseFloat(css?.paddingBottom ?? "0") || 0),
        navInnerLeft: (box?.left ?? -1) + (parseFloat(css?.paddingLeft ?? "0") || 0),
        navInnerRight: (box?.right ?? -1) - (parseFloat(css?.paddingRight ?? "0") || 0),
        links: links.length,
        minLinkWidth: links.length ? Math.min(...links.map(x => x.width)) : 0,
        minLinkHeight: links.length ? Math.min(...links.map(x => x.height)) : 0,
        maxLinkBottom: links.length ? Math.max(...links.map(x => x.bottom)) : -1,
        minLinkLeft: links.length ? Math.min(...links.map(x => x.left)) : -1,
        maxLinkRight: links.length ? Math.max(...links.map(x => x.right)) : -1,
        contentTop: content?.getBoundingClientRect().top ?? -1,
        safeTop: parseFloat(getComputedStyle(root).getPropertyValue("--native-safe-top")) || 0,
        nativeInsetsReady: root.dataset.novaInsetsReady === "true",
        nativeWindowGeneration: root.dataset.novaInsetsWindow === undefined
          ? undefined : Number(root.dataset.novaInsetsWindow),
        imeOpen: root.dataset.imeOpen === "true",
      };
      const layoutIssue = !shell ? "SHELL_MISSING"
        : !content ? "CONTENT_MISSING"
        : !nav ? "BOTTOM_NAV_MISSING"
        // A permanent frame can appear before an async route. The native
        // watchdog must NOT mistake the three tabs for a usable gallery.
        : import.meta.env.VITE_CAPACITOR_BUILD === "1" && !routed
          ? "ROUTE_CONTENT_NOT_MOUNTED"
          : assessGalleryLayout(values);
      const signal = { ...values, layoutIssue };
      if (nativeFrame) publishLayout.observe(signal);
      const acknowledged = publishLayout.isAcknowledged(signal);
      const ready = layoutIssue === "OK" && acknowledged;
      // A previously accepted frame is not proof of its changed geometry.
      // In native mode, retire readiness until the current measurement is accepted.
      if (nativeFrame && !ready && clearGalleryLayoutReadiness(root)) {
        // A real loss of previously acknowledged geometry (including a
        // valid-to-valid size change) gets one fresh measurement budget.
        // Repeated pending observations never renew it.
        watchdogChecks = 0;
        insetRetryCount = 0;
        initialAckRechecked = false;
      }
      if (ready) {
        const firstReady = reconcileGalleryLayoutReadiness(root, true);
        if (firstReady) {
          if (nativeFrame) console.info("[NovaBoot] layout-js-ready");
          document.dispatchEvent(new Event("nova-gallery-layout-ready"));
        }
        if (watchdog !== undefined) {
          clearInterval(watchdog);
          watchdog = undefined;
        }
      } else if (layoutIssue !== "OK" && layoutIssue !== lastReportedIssue) {
        // Log once per distinct problem. No photos, IDs, paths or secrets.
        console.warn("[NovaLayout] " + layoutIssue +
          " viewport=" + values.viewportWidth + "x" + values.viewportHeight +
          " nav=" + values.navWidth + "x" + values.navHeight +
          " insets=" + values.nativeInsetsReady);
      }
      lastReportedIssue = layoutIssue;
      // Do not stop the startup watchdog or release ad initialization
      // until the native bridge has acknowledged a valid layout.
      if (!acknowledged) publishLayout(signal);
      // Retry BOTH early native insets and not-yet-laid-out navigation.
      // This is bounded, and real OS events still refresh measurements.
      if ((layoutIssue !== "OK" || !acknowledged) && insetRetryCount < MAX_INSET_RETRIES
          && pendingRetry === undefined) {
        // Keep one retry alive across unrelated resize/observer notifications.
        // Previously every schedule() cancelled the pending retry, so a busy
        // old WebView could remain forever without a fresh native snapshot.
        insetRetryCount++;
        pendingRetry = setTimeout(() => {
          pendingRetry = undefined;
          if (nativeFrame && !isSystemWindowAvailable()) return;
          // The Capacitor platform may not have been injected at the first
          // React commit. Retry initialization as well as snapshot reads.
          // A measured safe area does not need another native snapshot
          // merely because the separate layout receipt is still pending.
          if (shouldRefreshLayoutInsets(document.documentElement.dataset.novaInsetsReady)) {
            // Use the same admission path as first frame commit. If the
            // bridge has only just appeared, initialization already starts
            // its read; do not queue a second immediate request.
            ensureSystemInsetsForLayout();
          }
          schedule();
        }, 1200);
      } else if (layoutIssue === "OK" && acknowledged) {
        insetRetryCount = 0;
        if (pendingRetry !== undefined) {
          clearTimeout(pendingRetry);
          pendingRetry = undefined;
        }
      }
    };
    const schedule = () => {
      if (disposed || (nativeFrame && !isSystemWindowAvailable())) return;
      // A ResizeObserver/inset storm previously cancelled and recreated
      // the same two rAF callbacks and timeout repeatedly before first
      // paint on the affected old WebView. One pending batch is enough.
      if (cancelPaintOpportunity !== undefined) return;
      // Do not postpone this timer when the nav keeps resizing, even if
      // requestAnimationFrame is suspended by the WebView compositor.
      // Observer storms cannot renew an exhausted startup budget. Normal
      // window events and the bounded inset retry still measure current DOM.
      if (watchdog === undefined && watchdogChecks < MAX_WATCHDOG_CHECKS) {
        watchdog = setInterval(() => {
          if (document.visibilityState === "hidden" || (nativeFrame && !isSystemWindowAvailable())) return;
          report();
          watchdogChecks++;
          if (watchdogChecks >= MAX_WATCHDOG_CHECKS && watchdog !== undefined) {
            clearInterval(watchdog);
            watchdog = undefined;
          }
        }, 1500);
      }
      // Do not cancel an already scheduled native-insets retry here.
      // The same exception-safe, exactly-once frame/deadline primitive
      // used by the Android route loader also protects geometry reporting.
      // Preserve the existing two frames or 850ms fallback, with no extra
      // task after a successful second frame.
      cancelPaintOpportunity = afterNativeFirstPaint(() => {
        cancelPaintOpportunity = undefined;
        report();
      }, 850, false);
    };
    schedule();
    // The child route may become available only after the persistent root
    // frame was committed. Observe the direct route slot so async route
    // completion promptly refreshes real geometry, without polling forever.
    const routeSlot = document.querySelector("[data-app-content]");
    const routeObserver = new MutationObserver(records => {
      // The direct child may be replaced by Suspense or an error boundary.
      // Observe its persistent parent, ignoring ordinary photo tile changes.
      if (!hasRouteMarkerMutation(records)) return;
      // React can remove and insert a route in the same mutation batch.
      // Identical geometry is not evidence for the newly mounted route.
      if (nativeFrame && (hasRemovedRouteMarker(records) ||
          !routeSlot?.querySelector("[data-nova-route-content]"))) {
        clearGalleryLayoutReadiness(document.documentElement);
        publishLayout.invalidate();
        // A genuinely replaced route is a new startup measurement target.
        // Do not inherit the exhausted retry budget of its predecessor.
        watchdogChecks = 0;
        insetRetryCount = 0;
        initialAckRechecked = false;
      }
      schedule();
    });
    if (routeSlot) routeObserver.observe(routeSlot, { childList: true, subtree: true });
    // Label changes due to locale or font scaling can alter tab dimensions.
    const nav = document.querySelector("[data-bottom-nav]");
    let navObserver: ResizeObserver | undefined;
    if (nav && typeof ResizeObserver !== "undefined") {
      navObserver = new ResizeObserver(schedule);
      navObserver.observe(nav);
    }
    let layoutBlurred = false;
    const onVisibility = () => {
      if (!nativeFrame) return;
      if (document.visibilityState === "hidden") {
        clearGalleryLayoutReadiness(document.documentElement);
        publishLayout.invalidate();
        cancelPaintOpportunity?.();
        cancelPaintOpportunity = undefined;
        if (pendingRetry !== undefined) clearTimeout(pendingRetry);
        pendingRetry = undefined;
        if (watchdog !== undefined) clearInterval(watchdog);
        watchdog = undefined;
      } else if (document.visibilityState === "visible") {
        // A new foreground generation has one fresh bounded budget.
        layoutBlurred = false;
        watchdogChecks = 0;
        insetRetryCount = 0;
        initialAckRechecked = false;
        schedule();
      }
    };
    const onNativeInsets = () => {
      const ready = document.documentElement.dataset.novaInsetsReady === "true";
      if (nativeFrame && !ready && insetsWereReady) {
        clearGalleryLayoutReadiness(document.documentElement);
        publishLayout.invalidate();
        watchdogChecks = 0;
        insetRetryCount = 0;
        initialAckRechecked = false;
      }
      insetsWereReady = ready;
      schedule();
    };
    const onBlur = () => {
      if (!nativeFrame || layoutBlurred) return;
      layoutBlurred = true;
      // A blur may happen while insets are already pending, so no new
      // inset-state event would otherwise retire an outstanding receipt.
      clearGalleryLayoutReadiness(document.documentElement);
      publishLayout.invalidate();
      initialAckRechecked = false;
      schedule();
    };
    const onFocus = () => {
      layoutBlurred = false;
      schedule();
    };
    if (nativeFrame) {
      document.addEventListener("visibilitychange", onVisibility);
      window.addEventListener("blur", onBlur);
    }
    document.addEventListener("nova-native-insets", onNativeInsets);
    window.addEventListener("resize", schedule);
    window.addEventListener("orientationchange", schedule);
    window.addEventListener("focus", onFocus);
    if (import.meta.env.VITE_CAPACITOR_BUILD === "1") {
      // Matrix 316: the native root and its child route committed on API29,
      // but deferred layout reporting did not reliably reach Android.
      // Take one real measurement inside the native layout commit, before
      // depending on rAF/timer callbacks. Keep the existing watchdog and
      // strict native acknowledgement; this is NOT a readiness shortcut.
      // The current failure occurs after the initial layout call reaches
      // native, but before its JS receipt or actual first paint. Separate
      // that call from the synchronous React commit on the legacy path.
      // Do not require rAF: a single task yields the commit, then remeasures.
      cancelInitialReport = afterInitialLayoutCommit(deferInitialReport, () => {
        initialReportBlocked = false;
        if (disposed) return;
        console.info("[NovaBoot] initial-layout-report-start");
        try {
          report();
          console.info("[NovaBoot] initial-layout-report-finished");
        } catch {
          console.warn("[NovaBoot] initial-layout-report-failed");
        }
      });
    }
    return () => {
      disposed = true;
      cancelInitialReport?.();
      publishLayout.dispose();
      if (nativeFrame) clearGalleryLayoutReadiness(document.documentElement);
      if (watchdog !== undefined) clearInterval(watchdog);
      if (pendingRetry !== undefined) clearTimeout(pendingRetry);
      cancelPaintOpportunity?.();
      cancelPaintOpportunity = undefined;
      routeObserver.disconnect();
      navObserver?.disconnect();
      if (nativeFrame) {
        document.removeEventListener("visibilitychange", onVisibility);
        window.removeEventListener("blur", onBlur);
      }
      document.removeEventListener("nova-native-insets", onNativeInsets);
      window.removeEventListener("resize", schedule);
      window.removeEventListener("orientationchange", schedule);
      window.removeEventListener("focus", onFocus);
    };
  }, []);
  return (
    // Fixed app frame: [status bar inset] → [scrollable content] → [bottom nav].
    // The content is the ONLY scroll container, so sticky headers inside it
    // pin to the frame and never drift while scrolling.
    <div
      data-app-shell
      className="fixed inset-0 flex flex-col overflow-hidden"
      style={{
        position: "fixed", top: 0, right: 0, bottom: 0, left: 0,
        display: "flex", flexDirection: "column", overflow: "hidden",
        paddingTop: "var(--app-safe-top)",
        paddingLeft: "var(--app-safe-left)",
        paddingRight: "var(--app-safe-right)",
        background: "var(--color-background)",
      }}
    >
      <div data-app-content className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden overscroll-contain"
        style={{ flex: "1 1 auto", minHeight: 0, minWidth: 0, overflowY: "auto", overflowX: "hidden" }}>
        <div
          className="mx-auto w-full max-w-5xl"
          style={{ paddingBottom: "var(--app-nav-reserve)", minWidth: 0 }}
        >
          {children}
        </div>
      </div>
      <BottomNav />
    </div>
  );
}

export function ScreenHeader({
  title, subtitle, right, back,
}: { title: string; subtitle?: string; right?: ReactNode; back?: ReactNode }) {
  const [lang] = useLang();
  return (
    <header className="sticky top-0 z-40 glass-strong px-4 pt-2 pb-2">
      <div className="flex min-h-8 items-center justify-between gap-3">
        <div className="min-w-0 flex items-center gap-3">
          {back}
          <div className="min-w-0">
            <h1 data-localized-text dir={lang === "ar" ? "rtl" : "ltr"} className="truncate text-lg font-semibold leading-tight">{title}</h1>
            {subtitle && (
              <p dir={lang === "ar" ? "rtl" : "ltr"} className="truncate text-[11px] text-muted-foreground leading-tight">{subtitle}</p>
            )}
          </div>
        </div>
        {right && <div className="flex min-w-0 shrink-0 items-center justify-end gap-1">{right}</div>}
      </div>
    </header>
  );
}
