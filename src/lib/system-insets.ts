import { Capacitor, registerPlugin } from "@capacitor/core";
import { createBoundedSnapshotReader, createSingleFlightRefresh } from "./single-flight-refresh";
import { createRecoverableNativeListener } from "./recoverable-native-listener";
import { applySystemInsetCss } from "./system-inset-css";
import { normalizeSystemInsets, fitInsetsToViewport, isMeasuredViewport, isTrustedNativeInsetsSnapshot, type RawSystemInsets } from "./insets-math";

type Insets = RawSystemInsets & { measured?: boolean; revision?: number; windowGeneration?: number };
import type { GalleryLayoutEvidence } from "./gallery-geometry";
export type { GalleryLayoutEvidence } from "./gallery-geometry";

interface SystemInsetsPlugin {
  getInsets(): Promise<Insets>;
  signalUiReady(options: GalleryLayoutEvidence): Promise<void>;
  setSystemBarAppearance(options: { lightBackground: boolean }): Promise<void>;
  addListener(name: "insetsChanged", cb: (insets: Insets) => void):
    Promise<{ remove: () => Promise<void> }>;
}

const nativeInsets = registerPlugin<SystemInsetsPlugin>("SystemInsets");
let initialized = false;
let pushedVersion = 0;
let windowVersion = 0;
// Older WebViews may omit the matching focus event after blur. Visibility
// gates reads; actual native Activity focus gates layout acceptance. Never
// permanently disable the recovery path based on a browser focus flag.
export const isSystemWindowAvailable = () =>
  typeof document === "undefined" || document.visibilityState !== "hidden";
const visible = isSystemWindowAvailable;
let lastAppliedNativeInsets: Insets | null = null;
let nativeRefresh: (() => void) | null = null;
let nativeResubscribe: (() => void) | null = null;
let nativeViewportRefresh: (() => void) | null = null;
let nativeEnsureLayoutInsets: (() => void) | null = null;
let nativeRetireRejectedLayout: ((generation: number | undefined) => void) | null = null;

/** The app window may resize without the OS sending a new inset event.
 * Recalculate against the last real snapshot immediately while requesting
 * a fresh native read. This prevents stale padding during fold/rotation.
 */
export function refreshSystemInsetsForViewport(): void {
  if (!Capacitor.isNativePlatform() || !visible()) return;
  if (nativeViewportRefresh) nativeViewportRefresh();
  else nativeRefresh?.();
}

/** Reuse a current measured startup snapshot instead of adding another
 * native request at the React frame commit. Real viewport changes and
 * pending generations still require a fresh measurement. */
export function ensureSystemInsetsForLayout(): void {
  if (!Capacitor.isNativePlatform() || !visible()) return;
  if (!initialized) {
    initSystemInsets();
    return;
  }
  nativeEnsureLayoutInsets?.();
}

/**
 * Native Android 7+ WindowInsets are the source of truth for status/navigation
 * bars, not manufacturer heuristics. Gesture edge regions do not add side gaps.
 * Updates also happen when the keyboard, window or navigation mode changes.
 */
export function initSystemInsets(): void {
  if (initialized || !Capacitor.isNativePlatform() || typeof document === "undefined") return;
  initialized = true;
  let last = "";
  let lastNativeRevision = 0;
  let lastNativeWindow: number | undefined;
  const validWindow = (value: number | undefined): boolean =>
    value === undefined ? lastNativeWindow === undefined :
      Number.isSafeInteger(value) && value > 0 &&
      (lastNativeWindow === undefined || value >= lastNativeWindow);
  const newerWindow = (i: Insets): boolean =>
    i.windowGeneration !== undefined && i.windowGeneration !== lastNativeWindow;
  // A native read and event are captured on Android's main thread, but
  // their callbacks may arrive in the reverse order. Reject old receipts
  // before they can overwrite the current window's geometry.
  const isNewReceipt = (i: Insets) => validWindow(i.windowGeneration) &&
    (i.revision === undefined ? lastNativeRevision === 0
      : Number.isSafeInteger(i.revision) && i.revision > lastNativeRevision);
  // Cached CSS padding may be displayed while returning to the app, but
  // it is not evidence that the new foreground window has been measured.
  let needsForegroundSnapshot = !visible();
  const markInsetsPending = () => {
    const root = document.documentElement;
    if (root.dataset.novaInsetsReady === "pending" && root.dataset.novaInsetsWindow === undefined) return;
    root.dataset.novaInsetsReady = "pending";
    delete root.dataset.novaInsetsWindow;
    // Retire the gallery acknowledgement immediately, before the next
    // deferred geometry report or fresh native measurement.
    document.dispatchEvent(new Event("nova-native-insets"));
  };
  // Some older Android WebViews first return an unmeasured inset snapshot
  // even after a real WindowInsets event. A late "pending" response must
  // never revoke a known-good safe-area layout.
  let pendingRetry: ReturnType<typeof setTimeout> | undefined;
  let pendingRetryCount = 0;
  const MAX_PENDING_RETRIES = 4;
  const retryPending = () => {
    if (!visible() || (lastAppliedNativeInsets && !needsForegroundSnapshot) ||
        pendingRetry !== undefined || pendingRetryCount >= MAX_PENDING_RETRIES) return;
    pendingRetryCount++;
    pendingRetry = setTimeout(() => {
      pendingRetry = undefined;
      nativeRefresh?.();
    }, pendingRetryCount * 400);
  };
  const apply = (i: Insets, authoritative = true) => {
    if (!visible()) return;
    if (!isTrustedNativeInsetsSnapshot(i)) {
      // An explicitly unmeasured reply may still identify a new native
      // window. Old CSS is retained, but never certifies that window.
      if (authoritative && i?.measured === false && newerWindow(i) && isNewReceipt(i)) {
        lastNativeWindow = i.windowGeneration;
        if (i.revision !== undefined) lastNativeRevision = i.revision;
        retireWindow();
      }
      if (!lastAppliedNativeInsets || needsForegroundSnapshot) {
        // No trustworthy measurements yet: retry the native snapshot a
        // bounded number of times without claiming that bars are zero.
        markInsetsPending();
        retryPending();
      }
      // A transient unmeasured read cannot undo an earlier trusted event.
      return;
    }
    if (authoritative) {
      if (!isNewReceipt(i)) { if (needsForegroundSnapshot) retryPending(); return; }
      if (newerWindow(i)) {
        lastNativeWindow = i.windowGeneration;
        // Even identical CSS values belong to a new actual Android window.
        // Retire the earlier layout receipt before admitting this snapshot.
        markInsetsPending();
      }
      if (i.revision !== undefined) lastNativeRevision = i.revision;
      lastAppliedNativeInsets = i;
      needsForegroundSnapshot = false;
      pendingRetryCount = 0;
      if (pendingRetry !== undefined) {
        clearTimeout(pendingRetry);
        pendingRetry = undefined;
      }
    }
    const safe = fitInsetsToViewport(normalizeSystemInsets(i),
      window.innerWidth, window.innerHeight);
    const values = [safe.top, safe.bottom, safe.left, safe.right];
    const keyboard = safe.keyboardVisible;
    // The window can shrink while Android's raw insets remain unchanged.
    // Include viewport dimensions when deciding whether to recompute.
    const key = values.join(":") + ":" + keyboard +
      ":" + window.innerWidth + ":" + window.innerHeight;
    const root = document.documentElement;
    const ready = !needsForegroundSnapshot && isMeasuredViewport(window.innerWidth, window.innerHeight)
      ? "true" : "pending";
    // A discarded early native snapshot may flip readiness to pending even
    // if the physical bar dimensions are identical. Do NOT stop there:
    // otherwise React never sees 'true' again and CI reports NO_REACT_SHELL.
    const windowStamp = ready === "true" && i.windowGeneration !== undefined
      ? String(i.windowGeneration) : undefined;
    if (key === last && root.dataset.novaInsetsReady === ready &&
        root.dataset.novaInsetsWindow === windowStamp) return;
    last = key;
    // A new window stamp or viewport dimension is not necessarily a new
    // CSS value. Avoid re-invalidating the root's inherited styles and
    // waking the bottom-nav style observer for identical values.
    applySystemInsetCss(root, safe);
    // Expose a passive boot marker for emulator integration testing; no
    // private data or user photo metadata is involved.
    // A zero-sized WebView can occur before its first real frame. Preserve
    // the native inset values but report that viewport validation is pending.
    if (root.dataset.novaInsetsReady !== ready) root.dataset.novaInsetsReady = ready;
    if (root.dataset.novaInsetsWindow !== windowStamp) {
      if (windowStamp === undefined) delete root.dataset.novaInsetsWindow;
      else root.dataset.novaInsetsWindow = windowStamp;
    }
    // A real viewport or generation change still reaches the layout
    // observer even if all CSS values are identical.
    document.dispatchEvent(new Event("nova-native-insets"));
  };
  // The Android 10 WebView trace previously showed a burst of parallel
  // getInsets callbacks while the first React frame was still unpainted.
  // Never have more than one native read active or one queued follow-up.
  // Only read-only snapshots may be retired on timeout. A late result
  // cannot update CSS and at most two native callbacks can be outstanding.
  const readSnapshot = createBoundedSnapshotReader(() => nativeInsets.getInsets(), 5000, 2, () => {
    if (visible() && (!lastAppliedNativeInsets || needsForegroundSnapshot)) nativeRefresh?.();
  });
  let firstRequestLogged = false;
  let firstReplyLogged = false;
  let firstTrustedReplyLogged = false;
  const refresh = createSingleFlightRefresh(async () => {
    if (!visible()) return;
    const versionAtRequest = pushedVersion;
    const windowAtRequest = windowVersion;
    const widthAtRequest = window.innerWidth, heightAtRequest = window.innerHeight;
    if (!firstRequestLogged) {
      firstRequestLogged = true;
      console.info("[NovaBoot] insets-read-start");
    }
    try {
      const snapshot = await readSnapshot();
      if (!firstReplyLogged) {
        firstReplyLogged = true;
        console.info("[NovaBoot] insets-read-replied");
      }
      // Window generations are independent of event ordering. With native
      // revisions, a newer explicit read must not be discarded solely
      // because an older push arrived while its Promise was pending.
      // A viewport can change before its resize event is delivered. A
      // read from the old dimensions cannot certify the current frame.
      if (visible() && (widthAtRequest !== window.innerWidth ||
                        heightAtRequest !== window.innerHeight)) {
        refreshForWindow();
        return;
      }
      if (visible() && windowAtRequest === windowVersion &&
          (snapshot?.revision !== undefined || versionAtRequest === pushedVersion)) {
        if (!firstTrustedReplyLogged && isTrustedNativeInsetsSnapshot(snapshot)) {
          firstTrustedReplyLogged = true;
          console.info("[NovaBoot] insets-read-measured");
        }
        apply(snapshot);
      }
    } catch {
      // Activity recreation can reject an obsolete call. We will obtain a
      // fresh snapshot on the next lifecycle event; do not log private data.
      console.warn("[insets] native snapshot temporarily unavailable");
      retryPending();
    }
  });
  nativeRefresh = refresh;
  const reapplyMeasuredInsets = () => {
    if (lastAppliedNativeInsets) apply(lastAppliedNativeInsets, false);
  };
  // Read immediately rather than waiting for native listener registration;
  // then take another snapshot once subscribed to close any startup race.
  refresh();
  // Track actual dimensions before admitting either native delivery path.
  let windowWidth = window.innerWidth;
  let windowHeight = window.innerHeight;
  const subscribeInsets = createRecoverableNativeListener<Insets>(
    callback => nativeInsets.addListener("insetsChanged", callback),
    event => {
      if (!visible()) return;
      // A push may arrive before the resize event, just like a read reply.
      // Retire the old geometry and require a fresh explicit snapshot.
      if (window.innerWidth !== windowWidth || window.innerHeight !== windowHeight) {
        refreshForWindow();
        return;
      }
      // Native focus/configuration can change without a JS lifecycle event.
      // A newer native window must revoke old readiness even at equal size.
      // Only a fresh explicit read admits that new generation.
      if (isTrustedNativeInsetsSnapshot(event)) {
        if (!isNewReceipt(event)) return;
        if (newerWindow(event)) {
          lastNativeWindow = event.windowGeneration;
          if (event.revision !== undefined) lastNativeRevision = event.revision;
          retireWindow();
          refresh();
          return;
        }
      }
      // A push queued before backgrounding can arrive after resume. Only
      // a new explicit snapshot may open the current foreground generation.
      if (needsForegroundSnapshot) { refresh(); return; }
      // An incomplete or older push cannot supersede a real read in flight.
      if (isTrustedNativeInsetsSnapshot(event)) {
        if (!isNewReceipt(event)) return;
        pushedVersion++;
      }
      apply(event);
    },
    {
      onReady: refresh,
      onRetiredSlotAvailable: () => { if (visible()) nativeResubscribe?.(); },
      onFailure: () => {
        console.warn("[insets] native listener unavailable; retrying on resume");
        refresh();
      },
    },
  );
  nativeResubscribe = () => {
    if (!visible()) return;
    subscribeInsets();
    reapplyMeasuredInsets();
  };
  // Android resize/visualViewport.scroll may fire dozens of times before
  // a compositor frame. Keep prompt CSS padding from cached real insets,
  // but coalesce the bridge reads into a single bounded timer per burst.
  let queuedWindowRefresh = false;
  let windowRefreshTimer: ReturnType<typeof setTimeout> | undefined;
  const retireWindow = () => {
    windowVersion++;
    needsForegroundSnapshot = true;
    if (pendingRetry !== undefined) clearTimeout(pendingRetry);
    pendingRetry = undefined;
    pendingRetryCount = 0;
    if (windowRefreshTimer !== undefined) clearTimeout(windowRefreshTimer);
    windowRefreshTimer = undefined;
    queuedWindowRefresh = false;
    markInsetsPending();
  };
  const refreshForWindow = (immediate = false) => {
    if (!visible()) return;
    // Multi-window/fold resize need not dispatch orientationchange. Retire
    // reads from the previous window size before they can replace insets.
    // Same-size scroll/resize bursts do not invalidate valid replies.
    if (window.innerWidth !== windowWidth || window.innerHeight !== windowHeight) {
      windowWidth = window.innerWidth;
      windowHeight = window.innerHeight;
      // Same-size scroll/resize notifications cannot replenish retries.
      retireWindow();
    }
    nativeResubscribe?.();
    if (immediate) {
      if (windowRefreshTimer !== undefined) clearTimeout(windowRefreshTimer);
      windowRefreshTimer = undefined;
      queuedWindowRefresh = false;
      refresh();
      return;
    }
    if (queuedWindowRefresh) return;
    queuedWindowRefresh = true;
    windowRefreshTimer = setTimeout(() => {
      windowRefreshTimer = undefined;
      queuedWindowRefresh = false;
      refresh();
    }, 100);
  };
  nativeViewportRefresh = () => refreshForWindow(true);
  nativeEnsureLayoutInsets = () => {
    const current = lastAppliedNativeInsets && !needsForegroundSnapshot &&
      window.innerWidth === windowWidth && window.innerHeight === windowHeight &&
      document.documentElement.dataset.novaInsetsReady === "true" &&
      document.documentElement.dataset.novaInsetsWindow ===
        (lastAppliedNativeInsets.windowGeneration === undefined
          ? undefined : String(lastAppliedNativeInsets.windowGeneration));
    if (!current) refreshForWindow(true);
  };
  nativeRetireRejectedLayout = generation => {
    if (!visible()) return;
    const root = document.documentElement;
    const stamp = generation === undefined ? undefined : String(generation);
    // A delayed rejection for an old report must never retire a newer
    // measured window. Only a still-current ready stamp is affected.
    if (root.dataset.novaInsetsReady !== "true" || root.dataset.novaInsetsWindow !== stamp) return;
    retireWindow();
    refreshForWindow(true);
  };
  const refreshForLifecycle = () => {
    // A real foreground/window transition can make a previously unavailable
    // Android view measurable. Renew an exhausted startup budget once,
    // without allowing resize/scroll bursts to restart the retry loop.
    if ((!lastAppliedNativeInsets || needsForegroundSnapshot) && pendingRetry === undefined &&
        pendingRetryCount >= MAX_PENDING_RETRIES) pendingRetryCount = 0;
    refreshForWindow();
  };
  // A native listener may deliver its initial snapshot synchronously.
  // All window retirement handlers must exist before registration.
  if (visible()) subscribeInsets();
  // Native focus ownership can change without viewport dimensions or
  // document visibility changing (e.g. a system permission dialog).
  let lostWindowFocus = false;
  window.addEventListener("blur", () => {
    if (lostWindowFocus) return;
    lostWindowFocus = true;
    // Retire the old read and layout immediately. A bounded visible read
    // is safe; the native layout bridge independently rejects unfocused
    // Activities. Do not require a matching JS focus event to recover.
    retireWindow();
    refreshForWindow();
  });
  window.addEventListener("focus", () => {
    if (lostWindowFocus) {
      lostWindowFocus = false;
      retireWindow();
    }
    refreshForLifecycle();
  });
  window.addEventListener("pageshow", (event: PageTransitionEvent) => {
    // Restored documents can retain their prior dimensions and CSS, but
    // native window ownership and outstanding replies must be refreshed.
    if (event.persisted && visible()) retireWindow();
    refreshForLifecycle();
  });
  window.addEventListener("orientationchange", () => {
    // A reply captured in the old orientation is not the current safe area.
    // Keep the last measured layout until the new native measurement arrives.
    retireWindow();
    refreshForLifecycle();
  });
  window.visualViewport?.addEventListener("resize", () => refreshForWindow());
  window.visualViewport?.addEventListener("scroll", () => {
    // Panning/scrolling the visual viewport without changing the actual
    // layout viewport cannot change our OS inset measurement. Do not
    // compete with the first gallery layout receipt on every scroll.
    // Real resize, pending/retired geometry, lifecycle and native inset
    // events still take the original refresh path.
    if (window.innerWidth !== windowWidth || window.innerHeight !== windowHeight ||
        !lastAppliedNativeInsets || needsForegroundSnapshot ||
        document.documentElement.dataset.novaInsetsReady !== "true") {
      refreshForWindow();
    }
  });
  window.addEventListener("resize", () => refreshForWindow());
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") {
      // Some WebViews emit visibility restoration without a separate
      // focus event. A new explicit native read still has to succeed.
      lostWindowFocus = false;
      refreshForLifecycle();
    } else if (document.visibilityState === "hidden") {
      retireWindow();
    }
  });
}

/** Keep system button/gesture icons visible with the current app theme. */
export async function updateSystemBarAppearance(lightBackground: boolean): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  await nativeInsets.setSystemBarAppearance({ lightBackground });
}

/**
 * Only the mounted gallery UI sends this native handshake.
 * A WebView's loading progress alone cannot certify React has rendered.
 */
let loggedRawLayoutReply = false;
export async function signalGalleryUiReady(evidence: GalleryLayoutEvidence): Promise<void> {
  if (!Capacitor.isNativePlatform()) {
    if (import.meta.env.VITE_CAPACITOR_BUILD === "1")
      throw new Error("Native layout bridge not ready");
    return;
  }
  try {
    await nativeInsets.signalUiReady(evidence);
  } catch (error) {
    const code = (error as { code?: unknown } | null)?.code;
    if (code === "LAYOUT_WINDOW_STALE" && evidence.nativeInsetsReady) {
      // A native rejection can be the only delivered signal that Android
      // changed its window. Reacquire insets, not the rejected old layout.
      nativeRetireRejectedLayout?.(evidence.nativeWindowGeneration);
    }
    throw error;
  }
  // Separate actual transport completion from AppShell's current-generation
  // logical acknowledgement. This marker does not authorize readiness.
  if (!loggedRawLayoutReply && evidence.layoutIssue === "OK") {
    loggedRawLayoutReply = true;
    console.info("[NovaBoot] layout-native-reply");
  }
}
