// ─────────────────────────────────────────────────────────────────────────────
// Google Mobile Ads "Native Advanced" — first slot of the gallery folder grid.
//
// The only ad module in the app. The WebView always renders the slot
// container (<NativeAdTile />); on Android, NativeAdsPlugin.java draws a real
// NativeAdView over it once an ad is loaded. Web build: no-op, slot stays as
// a neutral fallback.
//
// State machine (one per process, survives remounts / list refreshes):
//   IDLE → LOADING → LOADED
//                  ↘ NO_FILL | FAILED | TIMED_OUT → (backoff) → LOADING
//   NO_INTERNET / WAITING_FOR_NETWORK when the device has no validated net.
// Timing: 8 s soft deadline per request (late fills are still shown),
// retries via backoffDelay(): 5 s → 10 s → 20 s → 30 s cap, ±20 % jitter.
// Connectivity and ad availability are separate checks: the network state
// comes from ConnectivityManager callbacks; ad availability only from the SDK.
// ─────────────────────────────────────────────────────────────────────────────

import { Capacitor, registerPlugin } from "@capacitor/core";
import { useSyncExternalStore } from "react";
import { backoffDelay } from "./backoff";
import { createLatestAsyncDispatcher } from "./native-ad-placement";
import { waitForNativePlugin } from "./native-ad-bridge-ready";
import { afterMeasuredGalleryLayout } from "./gallery-boot-gate";
import { createAsyncSnapshotGate, createRevisionReadSlot } from "./async-snapshot-gate";
import { notifyStoreListeners } from "./store-notify";
import { createBoundedSnapshotReader } from "./single-flight-refresh";
import { createRecoverableNativeListener, createBoundedNativeRegistration } from "./recoverable-native-listener";

export { cssColorToHex } from "./css-color";
import { cssColorToHex } from "./css-color";

/** Production native ad unit (debuggable builds swap in Google's test unit natively). */
export const NATIVE_AD_UNIT_ID = "ca-app-pub-9902253594429663/3903747602";
export const AD_SOFT_DEADLINE_MS = 8_000;

export type AdState =
  | "IDLE"
  | "NO_INTERNET"
  | "WAITING_FOR_NETWORK"
  | "LOADING"
  | "LOADED"
  | "NO_FILL"
  | "FAILED"
  | "TIMED_OUT"
  | "CONSENT_PENDING"
  | "CONSENT_REQUIRED";

type NetStatus = "none" | "unvalidated" | "online";

export interface NativeAdColors {
  surface: string;
  border: string;
  foreground: string;
  muted: string;
  accent: string;
  accentForeground: string;
}

export interface NativeAdBounds {
  x: number;
  y: number;
  width: number;
  height: number;
  clipTop: number;
  clipBottom: number;
  visible: boolean;
  label: string;
  colors: NativeAdColors;
}

interface NetInfo { status: NetStatus; transport: string }
interface ConsentStatus { required: boolean; canRequestAds: boolean; resolved: boolean; debugFallback?: boolean }

interface NativeAdsPlugin {
  getNetworkState(): Promise<NetInfo>;
  getAdStatus(): Promise<{ status: "LOADED" | "LOADING" | "IDLE" | "CONSENT_BLOCKED" }>;
  loadAd(options: { adId: string }): Promise<{ started: boolean; reason?: string }>;
  setBounds(options: NativeAdBounds): Promise<{ shown: boolean; reason?: string }>;
  getConsentStatus(): Promise<ConsentStatus>;
  log(options: { level: "info" | "warn" | "error"; message: string }): Promise<void>;
  getBuildInfo(): Promise<{ testAds: boolean; allowUnvalidatedNetwork: boolean }>;
  hide(): Promise<void>;
  destroy(): Promise<void>;
  addListener(event: "networkChanged", cb: (d: NetInfo) => void): Promise<{ remove: () => Promise<void> }>;
  addListener(event: "adLoaded" | "adGone", cb: () => void): Promise<{ remove: () => Promise<void> }>;
  addListener(event: "consentUpdated", cb: (d: ConsentStatus) => void): Promise<{ remove: () => Promise<void> }>;
  addListener(
    event: "adFailed",
    cb: (d: { code: number; message: string; noFill: boolean }) => void,
  ): Promise<{ remove: () => Promise<void> }>;
}

const NativeAds = registerPlugin<NativeAdsPlugin>("NativeAds");
// Read-only status callbacks can disappear during Android recreation.
// Bound outstanding physical reads and allow later visible lifecycle
// recovery. Never apply a response after its logical deadline.
const readNetworkSnapshot = createBoundedSnapshotReader(() => NativeAds.getNetworkState(), 5000);
const readConsentSnapshot = createBoundedSnapshotReader(() => NativeAds.getConsentStatus(), 5000);
const readAdSnapshot = createBoundedSnapshotReader(() => NativeAds.getAdStatus(), 5000);
const readAdBuildInfo = createBoundedSnapshotReader(() => NativeAds.getBuildInfo(), 5000);
const registerAdListener = createBoundedNativeRegistration(5000);

export const isNativeAdSupported = () => Capacitor.isNativePlatform();

// ── Store (useSyncExternalStore) ────────────────────────────────────────────
let state: AdState = "IDLE";
const listeners = new Set<() => void>();
const ERROR_STATES: AdState[] = ["FAILED"];
const WARN_STATES: AdState[] = [
  "NO_FILL", "TIMED_OUT", "NO_INTERNET", "WAITING_FOR_NETWORK", "CONSENT_PENDING", "CONSENT_REQUIRED",
];
let lastDetail = "";
/** Logs to the WebView console and forwards to Android logcat (tag NativeAds). */
function adLog(level: "info" | "warn" | "error", message: string) {
  const line = `[ads] ${message}`;
  if (level === "error") console.error(line);
  else if (level === "warn") console.warn(line);
  else console.info(line);
  if (isNativeAdSupported()) {
    // Diagnostic output is optional: a synchronous bridge failure must
    // never interrupt consent state transitions or subscriber notification.
    try { void NativeAds.log({ level, message }).catch(() => {}); }
    catch { /* logcat bridge unavailable */ }
  }
}
function setState(next: AdState, detail = "") {
  if (next === state && detail === lastDetail) return;
  const prev = state;
  state = next;
  lastDetail = detail;
  const level = ERROR_STATES.includes(next) ? "error" : WARN_STATES.includes(next) ? "warn" : "info";
  adLog(level, `${prev} → ${next}${detail ? ` (${detail})` : ""}`);
  notifyStoreListeners(listeners);
}

/** True only for builds that use Google's test ad unit (debug); enables the on-tile state label. */
let testAdsBuild = false;
export const isTestAdsBuild = () => testAdsBuild;
export function subscribeNativeAd(cb: () => void) {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}
export const getNativeAdState = (): AdState => state;
export const getServerNativeAdState = (): AdState => "IDLE";

// ── Scheduler ───────────────────────────────────────────────────────────────
let net: NetStatus = "unvalidated";
let requestInFlight = false;
const requestFreshness = createAsyncSnapshotGate();
let attempt = 0;
let retryTimer: ReturnType<typeof setTimeout> | null = null;
let deadlineTimer: ReturnType<typeof setTimeout> | null = null;
let statusTimer: ReturnType<typeof setTimeout> | null = null;
const statusReads = createRevisionReadSlot<string>();
// Visibility is its own generation: an old reply must not become valid
// merely because the gallery has returned before its promise settles.
const statusVisibility = createAsyncSnapshotGate();
let statusChecksRemaining = 0;
const AD_STATUS_CHECK_MS = 15_000;
let foreground = true;
let screenActive = 0; // number of mounted ad slots (0 or 1)
let started = false;
let starting: Promise<void> | null = null;
let startRetryTimer: ReturnType<typeof setTimeout> | null = null;
let bridgeRetryCount = 0;
 let canRequestAds = false;
let bootReadyCancel: (() => void) | null = null;
const networkFreshness = createAsyncSnapshotGate();
const consentFreshness = createAsyncSnapshotGate();
const privacyFreshness = createAsyncSnapshotGate();

// On affected Google emulator WebViews, the initial JS bridge stalled during
// five optional NativeAds.addListener calls, BEFORE SystemInsets.getInsets
// could return and the gallery could paint. Let the mandatory gallery/insets
// bridge establish the real UI first. This only changes startup ordering:
// the same UMP gate, Native Advanced slot and native ad configuration remain.
function hasMeasuredGalleryLayout(): boolean {
  return typeof document !== "undefined" &&
    document.documentElement.dataset.novaBootPhase === "gallery-layout-ready";
}
function startAdsAfterLayout() {
  if (!isNativeAdSupported() || screenActive === 0 || !hasMeasuredGalleryLayout()) return;
  const alreadyStarted = started;
  void start().then(() => {
    if (screenActive === 0) return;
    if (alreadyStarted && !canRequestAds) void refreshPendingConsent();
    if (state === "LOADED" || !canRequestAds) return;
    if (!requestInFlight && retryTimer === null) void requestAd();
  });
}
function watchGalleryLayout() {
  if (bootReadyCancel || typeof document === "undefined") return;
  bootReadyCancel = afterMeasuredGalleryLayout(() => {
    bootReadyCancel = null;
    startAdsAfterLayout();
  });
}

function clearRetry() {
  if (retryTimer !== null) clearTimeout(retryTimer);
  retryTimer = null;
}
function clearDeadline() {
  if (deadlineTimer !== null) clearTimeout(deadlineTimer);
  deadlineTimer = null;
}
const inForeground = () => foreground &&
  (typeof document === "undefined" || document.visibilityState !== "hidden");
const eligible = () => inForeground() && screenActive > 0 && state !== "LOADED";

function scheduleRetry() {
  // A late SDK error cannot create another timer after UMP consent is gone.
  if (!canRequestAds || retryTimer !== null || !eligible() || net !== "online") return;
  const delay = backoffDelay(attempt);
  attempt += 1;
  retryTimer = setTimeout(() => {
    retryTimer = null;
    void requestAd();
  }, delay);
}

function normalizeNetwork(status: unknown): NetStatus {
  return status === "online" || status === "none" ? status : "unvalidated";
}

function onNetwork(raw: unknown, nativeEvent = false) {
  const status = normalizeNetwork(raw);
  const wasWaiting = waitingForCurrentNetwork();
  networkFreshness.advance();
  const prev = net;
  net = status;
  // Connectivity is independent of UMP. Never overwrite a pending/refused
  // consent state with a network error while requests are forbidden.
  if (!canRequestAds) {
    // Recover a lost UMP callback on an actual reconnection, not on every
    // duplicate online event or after an explicit final refusal.
    if (nativeEvent && prev !== "online" && status === "online" && state === "CONSENT_PENDING")
      void refreshPendingConsent();
    return;
  }
  if (state === "LOADED") {
    // A native creative can expire while disconnected without a delivered
    // adGone callback. Verify the existing creative once on reconnection
    // rather than leaving an empty slot or requesting a duplicate ad.
    if (status === "online" && prev !== "online") void reconcileAdStatus();
    return;
  }
  if (status === "none") {
    clearRetry();
    if (!requestInFlight) setState("NO_INTERNET");
    return;
  }
  if (status === "unvalidated") {
    clearRetry();
    if (!requestInFlight) setState("WAITING_FOR_NETWORK");
    return;
  }
  // Connectivity restored → fresh schedule, single controlled attempt.
  if (prev !== "online") {
    attempt = 0;
    clearRetry();
    if (requestInFlight) {
      if (statusChecksRemaining === 0) statusChecksRemaining = 4;
      void reconcileAdStatus();
      scheduleStatusCheck();
    } else void requestAd();
  } else if (wasWaiting && !requestInFlight && retryTimer === null) {
    // The native event supersedes an outstanding, possibly stalled read.
    // Do not start another read or reset ordinary ad retry backoff.
    void requestAd();
  }
}

function clearStatusTimer() {
  if (statusTimer !== null) clearTimeout(statusTimer);
  statusTimer = null;
}

function scheduleStatusCheck() {
  if (statusTimer !== null || statusChecksRemaining <= 0 || !requestInFlight ||
      !inForeground() || screenActive === 0 || !canRequestAds) return;
  statusTimer = setTimeout(() => {
    statusTimer = null;
    statusChecksRemaining--;
    void reconcileAdStatus();
    scheduleStatusCheck();
  }, AD_STATUS_CHECK_MS);
}

/** Recover an event lost while JS was suspended. Native state is read before
 * any retry; a current SDK load is never restarted just because JS timed out. */
async function reconcileAdStatus(): Promise<void> {
  if (!started || !canRequestAds || !inForeground() || screenActive === 0 ||
      (!requestInFlight && state !== "LOADED")) return;
  const token = requestFreshness.capture();
  const consentToken = consentFreshness.capture();
  const visibilityToken = statusVisibility.capture();
  const lease = statusReads.begin(`${token}:${consentToken}:${visibilityToken}`);
  if (!lease) return;
  try {
    const snapshot = await readAdSnapshot();
    if (!requestFreshness.isCurrent(token) || !consentFreshness.isCurrent(consentToken) ||
        !statusVisibility.isCurrent(visibilityToken) ||
        !canRequestAds || !inForeground() || screenActive === 0) return;
    if (snapshot?.status === "LOADED") {
      if (state !== "LOADED") onAdLoaded();
    } else if (snapshot?.status === "IDLE") {
      if (state === "LOADED") onAdGone();
      else if (requestInFlight) onAdFailed(false, "native request ended without callback");
    } else if (snapshot?.status === "CONSENT_BLOCKED") {
      // Hide immediately and refresh consent rather than treating this as
      // a network failure. No request may start until UMP allows it again.
      onConsent({ required: privacyRequired, resolved: false, canRequestAds: false });
      void refreshPendingConsent();
    }
  } catch { /* next bounded check or foreground event can recover */ }
  finally { statusReads.finish(lease); }
}

function onAdLoaded() {
  clearStatusTimer();
  requestFreshness.advance();
  requestInFlight = false;
  clearDeadline();
  clearRetry();
  attempt = 0;
  // A late ad must never be displayed after consent changes.
  if (!canRequestAds) {
    if (state !== "CONSENT_REQUIRED" && state !== "CONSENT_PENDING")
      setState("CONSENT_REQUIRED", "late ad discarded after consent changed");
    // Native consent revocation owns destruction; a delayed destroy here
    // could invalidate the next eligible request. Keep the overlay hidden.
    hideNativeAd();
    return;
  }
  setState("LOADED");
}

function onConsent(c: ConsentStatus) {
  // Every entry point (initial snapshot, native event and privacy form)
  // must validate the entire consent receipt before admitting an ad.
  // Preserve the last known privacy entry on malformed bridge responses.
  if (typeof c?.required !== "boolean" || typeof c?.resolved !== "boolean" ||
      typeof c?.canRequestAds !== "boolean") {
    c = { required: privacyRequired, resolved: false, canRequestAds: false };
  }
  consentFreshness.advance();
  setPrivacyRequired(c?.required === true);
  const was = canRequestAds;
  canRequestAds = c?.canRequestAds === true;
  if (c?.debugFallback === true) adLog("warn", "consent unresolved — DEBUG fallback allows test ads only");
  if (!canRequestAds) {
    clearStatusTimer();
    clearRetry();
    clearDeadline();
    requestFreshness.advance();
    requestInFlight = false;
    setState(c?.resolved === true ? "CONSENT_REQUIRED" : "CONSENT_PENDING",
      c?.resolved === true ? "consent does not permit ad requests" : "waiting for consent info");
    // Native UMP owns teardown; a delayed JS destroy could affect a new grant.
    hideNativeAd();
    return;
  }
  if (!was && state !== "LOADED") {
    attempt = 0;
    setState("IDLE");
    void requestAd();
  }
}

/** Native side no longer holds an ad (destroyed / torn down): resync and reload. */
function onAdGone() {
  if (state !== "LOADED") return;
  // Expiry supersedes any outstanding status/placement reply even when
  // offline or hidden and no new load can advance the request generation.
  requestFreshness.advance();
  setState("IDLE");
  attempt = 0;
  void requestAd();
}

function onAdFailed(noFill: boolean, detail = "") {
  clearStatusTimer();
  requestFreshness.advance();
  requestInFlight = false;
  clearDeadline();
  // SDK callbacks can arrive after the user withdraws consent. Keep the
  // actual UMP status instead of presenting an unrelated network/ad error.
  if (!canRequestAds || state === "CONSENT_REQUIRED" || state === "CONSENT_PENDING") return;
  if (state === "LOADED") return;
  if (net === "none") setState("NO_INTERNET", detail);
  else if (net === "unvalidated") setState("WAITING_FOR_NETWORK", detail);
  else setState(noFill ? "NO_FILL" : "FAILED", detail);
  scheduleRetry();
}

async function requestAd(): Promise<void> {
  if (!isNativeAdSupported() || !started || requestInFlight || !eligible()) return;
  if (!hasMeasuredGalleryLayout()) {
    watchGalleryLayout();
    return;
  }
  if (!canRequestAds) {
    // Never request (or retry) while consent forbids it; consentUpdated resumes us.
    clearRetry();
    return;
  }
  if (net !== "online") {
    setState(net === "none" ? "NO_INTERNET" : "WAITING_FOR_NETWORK");
    return;
  }
  if (waitingForCurrentNetwork()) return;
  requestInFlight = true;
  clearStatusTimer();
  statusChecksRemaining = 4;
  requestFreshness.advance();
  const requestToken = requestFreshness.capture();
  setState("LOADING");
  clearRetry();
  clearDeadline();
  deadlineTimer = setTimeout(() => {
    deadlineTimer = null;
    // Soft deadline: show fallback, keep the SDK request alive; a late
    // adLoaded still transitions to LOADED, a late adFailed schedules a retry.
    if (state === "LOADING") {
      setState("TIMED_OUT");
      scheduleStatusCheck();
    }
  }, AD_SOFT_DEADLINE_MS);
  try {
    const consentToken = consentFreshness.capture();
    const res = await NativeAds.loadAd({ adId: NATIVE_AD_UNIT_ID });
    if (!requestFreshness.isCurrent(requestToken)) return;
    // An invalid acknowledgement does not establish that the SDK did not
    // start. Retain the request and reconcile actual native state rather
    // than scheduling a competing load. The existing status budget applies.
    if (typeof res?.started !== "boolean" ||
        (res.reason !== undefined && typeof res.reason !== "string")) {
      void reconcileAdStatus();
      scheduleStatusCheck();
      return;
    }
    if (res.reason === "CONSENT_PENDING" || res.reason === "CONSENT_REQUIRED") {
      // Consent state, not an ad failure: no backoff loop.
      requestInFlight = false;
      clearStatusTimer();
      clearDeadline();
      if (consentFreshness.isCurrent(consentToken)) {
        // Native admission denial uses the same transition as UMP events.
        onConsent({required: privacyRequired,
          resolved: res.reason === "CONSENT_REQUIRED", canRequestAds: false});
      } else if (canRequestAds && state !== "LOADED") {
        // A newer consent decision permits a fresh attempt; the old
        // response did not start an SDK request.
        void requestAd();
      }
      return;
    }
    // This is an authoritative native cache acknowledgement, even if the
    // separate adLoaded event was lost during WebView recovery.
    if (res?.reason === "ALREADY_LOADED") {
      onAdLoaded();
      return;
    }
    if (res.started !== true && res.reason !== "LOAD_IN_PROGRESS") {
      // NO_ACTIVITY is the native bridge's explicit non-start response.
      // Unknown/absent reasons cannot prove that no SDK request exists.
      if (res.reason === "NO_ACTIVITY") onAdFailed(false, res.reason);
      else {
        void reconcileAdStatus();
        scheduleStatusCheck();
      }
    }
  } catch {
    // A rejected bridge callback is not proof that Android never started
    // the SDK request. Recover its actual state before allowing a retry.
    if (requestFreshness.isCurrent(requestToken)) {
      void reconcileAdStatus();
      scheduleStatusCheck();
    }
  }
}

/**
 * Wave Notes fixed cold-start ad failures by waiting for the real Capacitor
 * bridge, before registering listeners or asking UMP to initialize AdMob.
 * In this app the previous "started = true" happened BEFORE those calls:
 * a transient missing bridge could permanently leave ads uninitialized.
 * Keep Nova's own UMP, NativeAdsPlugin, ad slot and layout behavior.
 */
function scheduleBridgeRetry() {
  if (started || screenActive === 0 || !inForeground() || startRetryTimer !== null) return;
  const delay = Math.min(2_000 * (2 ** Math.min(bridgeRetryCount, 4)), 30_000);
  bridgeRetryCount += 1;
  adLog("warn", `NativeAds bridge not ready; retrying in ${delay} ms`);
  startRetryTimer = setTimeout(() => {
    startRetryTimer = null;
    if (screenActive > 0 && inForeground() && hasMeasuredGalleryLayout()) void start();
  }, delay);
}

async function initializeNativeAds(): Promise<void> {
  // isPluginAvailable remains false until the native Android bridge exposes
  // our custom NativeAds plugin. A registered JS proxy is not proof of that.
  const bridgeReady = await waitForNativePlugin(
    () => Capacitor.isNativePlatform() && Capacitor.isPluginAvailable("NativeAds"),
    12_000,
  );
  if (!bridgeReady) {
    scheduleBridgeRetry();
    return;
  }
  if (screenActive === 0 || !inForeground()) return;

  const handles: Array<{ remove: () => Promise<void> }> = [];
  // Retire queued callbacks from a partially registered listener generation.
  let active = true;
  try {
    handles.push(await registerAdListener("networkChanged", () => NativeAds.addListener("networkChanged", (d) => { if (active) onNetwork(d?.status, true); })));
    // A creative event received before the bridge verifies its build
    // identity cannot authorize display. The subsequent load call can
    // recover an existing native creative via ALREADY_LOADED.
    handles.push(await registerAdListener("adLoaded", () => NativeAds.addListener("adLoaded", () => { if (active && started) onAdLoaded(); })));
    handles.push(await registerAdListener("adFailed", () => NativeAds.addListener("adFailed", (d) => {
      if (!active || !started) return;
      if (typeof d?.noFill !== "boolean" || typeof d?.code !== "number" ||
          !Number.isFinite(d.code) || typeof d?.message !== "string") {
        // An invalid event is not a confirmed failed SDK request. Read
        // native status instead of starting a competing load/backoff.
        void reconcileAdStatus();
        scheduleStatusCheck();
        return;
      }
      onAdFailed(d.noFill, `code ${d.code}: ${d.message}`);
    })));
    handles.push(await registerAdListener("adGone", () => NativeAds.addListener("adGone", () => { if (active) onAdGone(); })));
    handles.push(await registerAdListener("consentUpdated", () => NativeAds.addListener("consentUpdated", (c) => { if (active) onConsent(c); })));

    // Ensure actual plugin calls work BEFORE treating initialization as done.
    // Network and UMP state are independent of popup/menu geometry.
    const build = await readAdBuildInfo();
    if (typeof build?.testAds !== "boolean") throw new Error("Invalid native ad build identity");
    testAdsBuild = build.testAds;
    notifyStoreListeners(listeners);

    started = true;
    bridgeRetryCount = 0;
    if (startRetryTimer !== null) clearTimeout(startRetryTimer);
    startRetryTimer = null;

    // The required listeners and build identity are installed. Neither
    // snapshot may hold the other hostage indefinitely. Each uses its own
    // single-flight/freshness guard; loading still needs BOTH validated
    // connectivity and affirmative native UMP consent.
    ensureAppLifecycleListener();
    if (!canRequestAds && state === "IDLE") setState("CONSENT_PENDING");
    void refreshVisibleNetwork();
    void refreshPendingConsent(true);
    if (canRequestAds && state !== "LOADED") void requestAd();
    adLog("info", "NativeAds bridge ready; awaiting authoritative network and UMP state");
  } catch (error) {
    // NEVER keep a half-installed listener set and mark start() successful.
    // That used to strand the loaded ad without any JS event subscriber.
    active = false;
    started = false;
    networkFreshness.advance();
    net = "unvalidated";
    onConsent({required:privacyRequired,resolved:false,canRequestAds:false});
    // Old callbacks are retired above. A stalled remove acknowledgement
    // must not prevent the next startup or cleanup of the other handles.
    // Each remove addresses its original listener handle, never a new one.
    for (const handle of handles) {
      try { void handle.remove().catch(() => {}); } catch { /* already detached */ }
    }
    adLog("error", `NativeAds startup incomplete: ${error instanceof Error ? error.message : String(error)}`);
    scheduleBridgeRetry();
  }
}

/** Retry a rejected optional subscription on the next visible lifecycle
 * event. Never duplicate a successful or still pending native listener. */
const subscribeAppLifecycle = createRecoverableNativeListener<{isActive: boolean}>(
  callback => import("@capacitor/app").then(({App}) => App.addListener("appStateChange", callback)),
  event => {
    if (typeof event?.isActive !== "boolean") return;
    foreground = event.isActive;
    if (!foreground) {
      statusVisibility.advance();
      clearStatusTimer();
      clearRetry();
      if (startRetryTimer !== null) clearTimeout(startRetryTimer);
      startRetryTimer = null;
      hideNativeAd();
      return;
    }
    resumeVisibleAds();
  },
);
function ensureAppLifecycleListener() {
  if (started) subscribeAppLifecycle();
}

const consentReads = createRevisionReadSlot<string>();
// Coalesce network reads within one visible generation. A new foreground
// can retire the old lease; the native reader still caps physical calls.
let pendingNetworkRead: { token: number; visibility: number } | null = null;

function waitingForCurrentNetwork(): boolean {
  return pendingNetworkRead !== null &&
    networkFreshness.isCurrent(pendingNetworkRead.token) &&
    statusVisibility.isCurrent(pendingNetworkRead.visibility);
}

async function refreshVisibleNetwork(): Promise<void> {
  if (!started || !inForeground() || screenActive === 0) return;
  const visibility = statusVisibility.capture();
  if (pendingNetworkRead?.visibility === visibility) return;
  const lease = {token: networkFreshness.capture(), visibility};
  pendingNetworkRead = lease;
  const current = () => networkFreshness.isCurrent(lease.token) &&
    statusVisibility.isCurrent(lease.visibility) && inForeground() && screenActive > 0;
  try {
    const snapshot = await readNetworkSnapshot();
    if (current()) onNetwork(snapshot?.status);
  } catch {
    // A failed current read is not proof that the previous network is online.
    if (current()) onNetwork("unvalidated");
  } finally {
    // Retired reads cannot unlock the new foreground's admission or start ads.
    if (pendingNetworkRead === lease) {
      pendingNetworkRead = null;
      if (statusVisibility.isCurrent(visibility) && inForeground() && screenActive > 0 &&
          state !== "LOADED" && !requestInFlight && retryTimer === null && net === "online")
        void requestAd();
    }
  }
}

/** UMP events can be missed during activity recreation or a suspended JS
 * bridge. Re-read the authoritative status only on a visible lifecycle
 * event, without opening a form ourselves or starting an ad backoff loop. */
async function refreshPendingConsent(initial = false): Promise<void> {
  if (!started || (!initial && canRequestAds) || !inForeground() || screenActive === 0) return;
  const token = consentFreshness.capture();
  const visibilityToken = statusVisibility.capture();
  const lease = consentReads.begin(`${token}:${visibilityToken}`);
  if (!lease) return;
  const current = () => consentFreshness.isCurrent(token) &&
    statusVisibility.isCurrent(visibilityToken) && inForeground() && screenActive > 0;
  try {
    const snapshot = await readConsentSnapshot();
    if (current()) onConsent(snapshot);
  } catch {
    // Never infer a grant from a failed or retired initial read.
    if (initial && current())
      onConsent({required:privacyRequired,resolved:false,canRequestAds:false});
  }
  finally { consentReads.finish(lease); }
}

function resumeVisibleAds() {
  if (!inForeground() || screenActive === 0) return;
  if (started) {
    ensureAppLifecycleListener();
    void refreshVisibleNetwork();
    if (!canRequestAds) void refreshPendingConsent();
  }
  if (started && canRequestAds && (requestInFlight || state === "LOADED")) {
    if (requestInFlight && statusChecksRemaining === 0) statusChecksRemaining = 4;
    void reconcileAdStatus();
    scheduleStatusCheck();
  }
  notifyStoreListeners(resumeListeners);
  if (state !== "LOADED" && !requestInFlight && retryTimer === null) {
    if (!started && hasMeasuredGalleryLayout()) startAdsAfterLayout();
  }
}

function onAdVisibilityChange() {
  if (document.visibilityState === "hidden") {
    statusVisibility.advance();
    clearStatusTimer();
    clearRetry();
    if (startRetryTimer !== null) clearTimeout(startRetryTimer);
    startRetryTimer = null;
    hideNativeAd();
  } else resumeVisibleAds();
}

function start(): Promise<void> {
  if (started || !isNativeAdSupported() || screenActive === 0 || !inForeground()) return Promise.resolve();
  if (starting) return starting;
  const run = initializeNativeAds();
  starting = run.finally(() => { starting = null; });
  return starting;
}

/** Called by the slot on mount; returns the unmount cleanup. */
export function activateNativeAdSlot(): () => void {
  screenActive += 1;
  if (isNativeAdSupported()) {
    if (screenActive === 1 && typeof document !== "undefined") {
      document.addEventListener("visibilitychange", onAdVisibilityChange);
      // A WebView restored from its page cache may not emit visibilitychange.
      window.addEventListener("pageshow", resumeVisibleAds);
    }
    if (hasMeasuredGalleryLayout()) {
      if (started) resumeVisibleAds();
      else startAdsAfterLayout();
    } else watchGalleryLayout();
  }
  let released = false;
  return () => {
    if (released) return;
    released = true;
    screenActive = Math.max(0, screenActive - 1);
    if (screenActive === 0) {
      statusVisibility.advance();
      if (typeof document !== "undefined") {
        document.removeEventListener("visibilitychange", onAdVisibilityChange);
        window.removeEventListener("pageshow", resumeVisibleAds);
      }
      if (isNativeAdSupported()) hideNativeAd();
      bootReadyCancel?.();
      bootReadyCancel = null;
      clearStatusTimer();
      clearRetry();
      if (startRetryTimer !== null) clearTimeout(startRetryTimer);
      startRetryTimer = null;
    }
  };
}

type PlacementCommand =
  | { type: "bounds"; bounds: NativeAdBounds }
  | { type: "hide" };

/**
 * setBounds and hide are asynchronous Capacitor commands. A previously
 * dispatched hide must never arrive AFTER a newer visible placement and
 * make the ad disappear until the next menu interaction. Keep the newest
 * requested state and serialize the bridge operations.
 */
const publishPlacement = createLatestAsyncDispatcher<PlacementCommand>(
  async (command) => {
    if (command.type === "hide") {
      await NativeAds.hide();
      return;
    }
    if (!started || !inForeground() || screenActive === 0 || !canRequestAds || state !== "LOADED") {
      await NativeAds.hide();
      return;
    }
    const requestToken = requestFreshness.capture();
    const consentToken = consentFreshness.capture();
    const visibilityToken = statusVisibility.capture();
    const result = await NativeAds.setBounds(command.bounds);
    // A previous screen's placement reply cannot invalidate a creative
    // after a rapid background/foreground or gallery navigation transition.
    if (!requestFreshness.isCurrent(requestToken) ||
        !consentFreshness.isCurrent(consentToken) ||
        !statusVisibility.isCurrent(visibilityToken) ||
        !inForeground() || screenActive === 0) return;
    if (result?.reason === "CONSENT_REQUIRED") {
      onConsent({required: privacyRequired, resolved: false, canRequestAds: false});
      void refreshPendingConsent();
      return;
    }
    if (result?.reason === "NO_AD") {
      onAdGone();
      return;
    }
    // Retry placement, not AdLoader; hidden/outside slots are valid outcomes.
    if (typeof result?.shown !== "boolean" ||
        (result.reason !== undefined && typeof result.reason !== "string") ||
        (!result.shown && result.reason !== "HIDDEN" &&
          result.reason !== "OUTSIDE_VISIBLE_AD_SLOT" && result.reason !== "AD_SLOT_TOO_SMALL")) {
      throw new Error("Native ad placement temporarily unavailable");
    }
  },
  () => adLog("warn", "native ad placement command failed"),
  [180, 500, 1200],
);

/** Show/reposition a loaded native ad regardless of menu-open state. */
export function setNativeAdBounds(bounds: NativeAdBounds) {
  if (!isNativeAdSupported()) return;
  if (!started || !inForeground() || screenActive === 0 || !canRequestAds || state !== "LOADED") return;
  publishPlacement({ type: "bounds", bounds });
}

/** Subscribe to foreground resumes so the slot can re-place the overlay. */
const resumeListeners = new Set<() => void>();
export function onAppResume(cb: () => void) {
  resumeListeners.add(cb);
  return () => {
    resumeListeners.delete(cb);
  };
}

export function hideNativeAd() {
  if (!isNativeAdSupported()) return;
  publishPlacement({ type: "hide" });
}

export function readThemeColors(): NativeAdColors {
  const s = getComputedStyle(document.documentElement);
  const v = (name: string, fb: string) => cssColorToHex(s.getPropertyValue(name).trim() || fb, fb);
  return {
    surface: v("--color-surface", "#1c1c1e"),
    border: v("--color-border", "#2c2c2e"),
    foreground: v("--color-foreground", "#ffffff"),
    muted: v("--color-muted-foreground", "#8e8e93"),
    accent: v("--color-accent", "#0a84ff"),
    accentForeground: v("--color-accent-foreground", "#ffffff"),
  };
}

// ── Google UMP privacy options (EEA / UK consent) ───────────────────────────
interface ConsentPlugin {
  getPrivacyOptionsStatus(): Promise<{ required: boolean }>;
  showPrivacyOptionsForm(): Promise<{ required: boolean; resolved?: boolean; canRequestAds?: boolean; debugFallback?: boolean }>;
}
const Consent = NativeAds as unknown as ConsentPlugin;
const readPrivacySnapshot = createBoundedSnapshotReader(() => Consent.getPrivacyOptionsStatus(), 5000);

let privacyRequired = false;
const privacyVisibility = createAsyncSnapshotGate();
let privacyRead: { token: number; visibility: number } | null = null;
let privacyFormInFlight = false;
const privacyListeners = new Set<() => void>();
function setPrivacyRequired(v: boolean) {
  privacyFreshness.advance();
  if (v === privacyRequired) return;
  privacyRequired = v;
  notifyStoreListeners(privacyListeners);
}
function watchPrivacy(event?: Event) {
  if (!isNativeAdSupported()) return;
  if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
  const token = privacyFreshness.capture();
  const visibility = privacyVisibility.capture();
  // The form's own follow-up must not issue a parallel request. A later
  // visible lifecycle can retire the previous screen's read.
  if (privacyRead && (!event ||
      (privacyRead.token === token && privacyRead.visibility === visibility))) return;
  if (event && privacyFormInFlight) return;
  const read = { token, visibility };
  privacyRead = read;
  // A legacy bridge can throw synchronously before returning a Promise.
  // The same cleanup must release its read guard for the next lifecycle.
  try {
    void readPrivacySnapshot().then((r) => {
      if (privacyFreshness.isCurrent(token) && privacyVisibility.isCurrent(visibility) &&
          (typeof document === "undefined" || document.visibilityState !== "hidden") &&
          typeof r?.required === "boolean")
        setPrivacyRequired(r.required);
    }).catch(() => { /* retry on focus or next settings visit */ })
      .finally(() => { if (privacyRead === read) privacyRead = null; });
  } catch {
    if (privacyRead === read) privacyRead = null;
  }
}

function onPrivacyVisibility(event: Event) {
  if (document.visibilityState === "hidden") {
    privacyVisibility.advance();
    return;
  }
  watchPrivacy(event);
}

function subscribePrivacy(cb: () => void) {
  const first = privacyListeners.size === 0;
  privacyListeners.add(cb);
  if (first && typeof window !== "undefined") {
    window.addEventListener("focus", watchPrivacy);
    window.addEventListener("pageshow", watchPrivacy);
    document.addEventListener("visibilitychange", onPrivacyVisibility);
    watchPrivacy();
  }
  return () => {
    privacyListeners.delete(cb);
    if (privacyListeners.size === 0 && typeof window !== "undefined") {
      window.removeEventListener("focus", watchPrivacy);
      window.removeEventListener("pageshow", watchPrivacy);
      document.removeEventListener("visibilitychange", onPrivacyVisibility);
      // An unmounted Settings screen cannot publish a late snapshot into
      // a later visit. The physical native reader keeps its existing cap.
      privacyVisibility.advance();
      privacyRead = null;
    }
  };
}

/** True only for users in a region where Google requires a privacy-options entry point. */
export function usePrivacyOptionsRequired(): boolean {
  return useSyncExternalStore(
    subscribePrivacy,
    () => privacyRequired,
    () => false,
  );
}

export async function showPrivacyOptions(): Promise<boolean> {
  if (!isNativeAdSupported() || privacyFormInFlight) return false;
  privacyFormInFlight = true;
  const formConsentToken = consentFreshness.capture();
  try {
    const privacyToken = privacyFreshness.capture();
    const form = await Consent.showPrivacyOptionsForm();
    // Apply the form result if no newer privacy update superseded it.
    if (privacyFreshness.isCurrent(privacyToken) && typeof form?.required === "boolean")
      setPrivacyRequired(form.required);
    // The current Android plugin returns its authoritative consent receipt
    // with the form itself. A newer push already applied that decision.
    if (typeof form?.required === "boolean" && typeof form.resolved === "boolean" &&
        typeof form.canRequestAds === "boolean") {
      if (consentFreshness.isCurrent(formConsentToken))
        onConsent({required:form.required,resolved:form.resolved,canRequestAds:form.canRequestAds,
          debugFallback:form.debugFallback});
      else if (state === "CONSENT_PENDING")
        // The form-opening event may be newer while its final event was
        // missed. Read current UMP instead of applying a superseded receipt.
        void refreshPendingConsent();
    } else {
      // Older bridge responses require a fresh read. If that fails, do not
      // keep an old grant that may have been withdrawn in the privacy form.
      // A newer authoritative push already settled the form; do not
      // supersede it with a legacy snapshot. Otherwise suspend admission
      // immediately, not only after a potentially stalled callback fails.
      if (consentFreshness.isCurrent(formConsentToken)) {
        onConsent({required:privacyRequired,resolved:false,canRequestAds:false});
        const token = consentFreshness.capture();
        try {
          const consent = await readConsentSnapshot();
          if (consentFreshness.isCurrent(token)) onConsent(consent);
        } catch { /* remain consent-pending until an authoritative update */ }
      } else if (state === "CONSENT_PENDING") {
        // An opening event is newer but not final. A legacy/incomplete
        // closing receipt still needs the same bounded reconciliation.
        void refreshPendingConsent();
      }
    }
    watchPrivacy();
    return true;
  } catch {
    // A rejected callback may have lost the result of a completed form.
    // Never keep an obsolete grant; a newer authoritative push still wins.
    if (canRequestAds && consentFreshness.isCurrent(formConsentToken)) {
      onConsent({required:privacyRequired,resolved:false,canRequestAds:false});
    }
    // A newer form-opening event is not a final decision. If the closing
    // event was lost, recover without another privacy form or ad backoff.
    if (state === "CONSENT_PENDING") void refreshPendingConsent();
    watchPrivacy();
    return false;
  } finally {
    privacyFormInFlight = false;
  }
}
