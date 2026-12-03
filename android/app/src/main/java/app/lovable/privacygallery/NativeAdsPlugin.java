package app.lovable.privacygallery;

import android.app.Activity;
import android.content.Context;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.text.TextUtils;
import android.util.Log;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.WebView;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.TextView;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.gms.ads.AdListener;
import com.google.android.gms.ads.AdLoader;
import com.google.android.gms.ads.AdRequest;
import com.google.android.gms.ads.LoadAdError;
import com.google.android.gms.ads.MobileAds;
import com.google.android.gms.ads.nativead.MediaView;
import com.google.android.gms.ads.nativead.NativeAd;
import com.google.android.gms.ads.nativead.NativeAdOptions;
import com.google.android.gms.ads.nativead.NativeAdView;
import com.google.android.ump.ConsentDebugSettings;
import com.google.android.ump.ConsentInformation;
import com.google.android.ump.ConsentRequestParameters;
import com.google.android.ump.UserMessagingPlatform;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * Google Mobile Ads "Native Advanced" bridge for the first gallery slot.
 *
 * The WebView always renders the slot container; this plugin draws a real
 * NativeAdView over it once an ad is loaded. Only SDK-registered asset views
 * (headline, body, icon, media, call-to-action, advertiser) are clickable.
 *
 * Methods:
 *   getNetworkState()            → { status, transport }
 *   loadAd({ adId })             → resolves immediately { started | reason };
 *                                   the outcome arrives as "adLoaded" / "adFailed"
 *   setBounds({...})             → positions/styles the overlay (CSS px)
 *   hide()                       → hides the overlay, keeps the ad
 *   destroy()                    → removes the overlay and destroys the ad
 * Events:
 *   networkChanged { status: none|unvalidated|online, transport: wifi|cellular|ethernet|other|none }
 *   adLoaded {}
 *   adFailed { code, message, noFill }
 */
@CapacitorPlugin(name = "NativeAds")
public class NativeAdsPlugin extends Plugin {

    private static final String TAG = "NativeAds";
    /** Google's official native-advanced test unit — used for every debuggable build. */

    private NativeAd nativeAd = null;
    // Native lifecycle is authoritative even if the JS hide callback is
    // delayed by a suspended WebView.
    private boolean activityForeground = true;
    private long nativeAdLoadedAt = -1;
    private final Runnable expireCachedAd = this::discardExpiredAd;

    /** Retire an expired creative; JS owns admission for any replacement.
     * The clock includes time spent asleep, unlike Handler's uptime clock. */
    private void discardExpiredAd() {
        if (nativeAd == null) return;
        long now = android.os.SystemClock.elapsedRealtime();
        if (NativeAdCacheLifetime.expired(nativeAdLoadedAt, now)) tearDown();
    }
    private boolean loading = false;
    private AdLoader activeLoader;
    private long activeLoaderStartedAt;
    private static final long LOADER_RECOVERY_AGE_MS = 45_000L;
    private final NativeAdRequestEpoch requestEpoch = new NativeAdRequestEpoch();
    // Google Mobile Ads initialization is asynchronous. The first AdLoader
    // must wait for its completion callback, as in the working Wave Notes app.
    private final NativeAdSdkGate sdkGate = new NativeAdSdkGate();
    private static final long SDK_INIT_TIMEOUT_MS = 35_000L;
    private final AtomicBoolean consentFlowStarted = new AtomicBoolean(false);
    // Main-thread admission: after handing control to UMP, never replay
    // an uncertain request just because an optional follow-up throws.
    private boolean consentUpdateSubmitted;
    // A debug timeout is not completion of the real UMP startup form.
    private boolean startupConsentFinished;
    // A single recovery attempt is allowed only after UMP explicitly
    // reports an update failure, never after an uncertain/missing callback.
    private long consentGeneration;
    private boolean consentUpdateFailed;
    private boolean consentRecoveryUsed;
    // An update success and its form completion are separate phases.
    private boolean startupFormSubmitted;
    private boolean startupFormDeferred;
    // Volatile: bridge reads can run outside the main-thread UMP flow.
    private volatile boolean startupFormOwnsConsent;
    private final java.util.concurrent.atomic.AtomicReference<PluginCall> privacyFormOwner = new java.util.concurrent.atomic.AtomicReference<>();
    private volatile ConsentInformation consentInfo = null;
    private volatile boolean lastPrivacyRequired;
    /** True once the consent info request for this session has completed (success or error). */
    private volatile boolean consentResolved = false;
    /** Debug builds only: set when the consent flow did not finish within DEBUG_CONSENT_FALLBACK_MS. */
    private volatile boolean debugConsentFallback = false;
    private final android.os.Handler mainHandler = new android.os.Handler(android.os.Looper.getMainLooper());
    private volatile ConnectivityManager.NetworkCallback netCallback = null;
    private String lastNetKey = "";

    private FrameLayout clipFrame = null;
    private NativeAdView adView = null;
    private TextView badgeView, headlineView, bodyView, advertiserView;
    private ImageView iconView;
    private Button ctaView;
    private MediaView mediaView;

    @Override
    public void load() {
        super.load();
        registerNetworkCallback();
        // Avoid launching Google UMP while Capacitor constructs the WebView.
        // The first JS consent/status request triggers UMP before any ad load.
    }

    private void ensureConsentFlow() {
        final Activity activity = getActivity();
        if (activity == null || activity.isFinishing() || activity.isDestroyed()) return;
        if (!consentFlowStarted.compareAndSet(false, true)) return;
        activity.runOnUiThread(() -> {
            try {
                gatherConsent();
            } catch (RuntimeException unavailable) {
                Log.w(TAG, "Consent initialization unavailable");
                retireFailedConsentStartup(false);
            }
        });
    }

    /**
     * Initialize only after UMP permits requests. Do not make an AdLoader
     * request until MobileAds' completion callback: initialization on its
     * own worker thread is NOT the same as readiness.
     */
    private void initSdk() {
        // All entry points (startup, delayed UMP callback, debug timeout
        // and explicit load) obey the same current privacy-form gate.
        if (!canRequestAds()) return;
        final long initialization = sdkGate.beginInitialization();
        if (initialization == 0L) return;
        try {
            final Context appCtx = getContext().getApplicationContext();
            new Thread(() -> {
                try {
                    MobileAds.initialize(appCtx, status -> mainHandler.post(() -> {
                        if (sdkGate.completeInitialization(initialization))
                            Log.i(TAG, "Mobile Ads SDK ready");
                    }));
                } catch (Throwable t) {
                    Log.w(TAG, "Mobile Ads SDK init failed");
                    mainHandler.post(() -> failSdkInitialization(initialization));
                }
            }, "mobile-ads-init").start();
        } catch (RuntimeException unavailable) {
            failSdkInitialization(initialization);
        }
    }

    private void failSdkInitialization(long initialization) {
        // A retired worker's failure cannot reset the current attempt or
        // clear its newer pending ad request.
        if (sdkGate.failInitialization(initialization))
            reportAdFailure(-1001, "SDK_INIT_FAILED");
    }

    /** A missed UMP event must never turn a privacy block into ad backoff. */
    static boolean permitsFailureBackoff(JSObject snapshot) {
        return snapshot != null && Boolean.TRUE.equals(snapshot.opt("canRequestAds"));
    }

    private boolean retireBlockedAdRequest(JSObject snapshot) {
        if (permitsFailureBackoff(snapshot)) return false;
        tearDown();
        notifyListeners("consentUpdated", snapshot, true);
        return true;
    }

    /** Reports a recoverable SDK failure only under current consent. */
    private void reportAdFailure(int code, String reason) {
        reportAdFailure(code, reason, false);
    }

    private void reportAdFailure(int code, String reason, boolean noFill) {
        if (retireBlockedAdRequest(consentStatus())) return;
        loading = false;
        activeLoader = null;
        activeLoaderStartedAt = 0;
        requestEpoch.invalidate();
        JSObject error = new JSObject();
        error.put("code", code);
        error.put("message", reason);
        error.put("noFill", noFill);
        notifyListeners("adFailed", error);
    }

    // ── Google UMP consent (EEA / UK) ───────────────────────────────────────
    /**
     * Requests the latest consent info on every launch and shows the consent
     * form when required. MobileAds.initialize() runs only once ads may be
     * requested; a previous session's consent lets ads start immediately.
     */
    static boolean mayRetryConsentUpdate(boolean failed, boolean used, boolean finished,
            boolean foreground, boolean privacyFormOpen, boolean online, Boolean umpAllowed) {
        return failed && !used && finished && foreground && !privacyFormOpen && online
                && Boolean.FALSE.equals(umpAllowed);
    }

    private void retryFailedConsentUpdate(boolean online) {
        if (!mayRetryConsentUpdate(consentUpdateFailed, consentRecoveryUsed,
                startupConsentFinished, activityForeground, privacyFormOwner.get() != null,
                online, readUmpPermission())) return;
        Activity activity = getActivity();
        if (activity == null || activity.isFinishing() || activity.isDestroyed()) return;
        consentRecoveryUsed = true;
        consentUpdateFailed = false;
        startupConsentFinished = false;
        consentResolved = false;
        debugConsentFallback = false;
        consentUpdateSubmitted = false;
        notifyListeners("consentUpdated", consentStatus(), true);
        try {
            gatherConsent();
        } catch (RuntimeException unavailable) {
            Log.w(TAG, "Consent recovery unavailable");
            retireFailedConsentStartup(true);
        }
    }

    static boolean mayRestartUnsubmittedConsent(boolean submitted, boolean recoveryUsed) {
        return !submitted && !recoveryUsed;
    }

    private void retireFailedConsentStartup(boolean recoveryUsed) {
        // An exception after submission is ambiguous: do not launch another
        // update, but retire callbacks and timers from this failed attempt.
        // The settings form must not remain blocked for the entire session.
        consentGeneration++;
        startupFormDeferred = false;
        startupFormOwnsConsent = false;
        startupConsentFinished = true;
        debugConsentFallback = false;
        consentResolved = false;
        consentUpdateFailed = false;
        if (mayRestartUnsubmittedConsent(consentUpdateSubmitted, recoveryUsed)) {
            consentFlowStarted.set(false);
        }
        if (!canRequestAds()) tearDown();
        notifyListeners("consentUpdated", consentStatus(), true);
    }

    static boolean mayAcceptConsentUpdateCallback(boolean formSubmitted) {
        return !formSubmitted;
    }

    private boolean ownsStartupConsent(Activity activity, long generation) {
        return generation == consentGeneration && !startupConsentFinished
                && activity == getActivity() && !activity.isFinishing() && !activity.isDestroyed();
    }

    static boolean maySubmitDeferredStartupForm(boolean deferred, boolean foreground, boolean ownsGeneration) {
        return deferred && foreground && ownsGeneration;
    }

    private void submitDeferredStartupForm(Activity activity, long generation) {
        if (activity == null || !maySubmitDeferredStartupForm(
                startupFormDeferred, activityForeground, ownsStartupConsent(activity, generation))) return;
        // Consume before calling UMP; synchronous callback or exception
        // cannot cause the same form to be submitted again on resume.
        startupFormDeferred = false;
        try {
            UserMessagingPlatform.loadAndShowConsentFormIfRequired(activity, formError -> {
                if (!ownsStartupConsent(activity, generation)) return;
                if (formError != null) Log.w(TAG, "consent form unavailable");
                finishStartupConsent();
            });
        } catch (RuntimeException unavailable) {
            Log.w(TAG, "Consent form unavailable");
            finishStartupConsent();
        }
    }

    private void gatherConsent() {
        final Activity activity = getActivity();
        if (activity == null || activity.isFinishing() || activity.isDestroyed()) {
            consentFlowStarted.set(false);
            return;
        }
        final long generation = ++consentGeneration;
        startupConsentFinished = false;
        startupFormSubmitted = false;
        startupFormDeferred = false;
        consentInfo = UserMessagingPlatform.getConsentInformation(activity);
        ConsentRequestParameters.Builder pb = new ConsentRequestParameters.Builder();
        // Debug-only geography override (BuildConfig values are empty in release).
        if (!BuildConfig.UMP_DEBUG_GEOGRAPHY.isEmpty()) {
            ConsentDebugSettings.Builder db = new ConsentDebugSettings.Builder(activity);
            switch (BuildConfig.UMP_DEBUG_GEOGRAPHY) {
                case "EEA": db.setDebugGeography(ConsentDebugSettings.DebugGeography.DEBUG_GEOGRAPHY_EEA); break;
                case "OTHER": db.setDebugGeography(ConsentDebugSettings.DebugGeography.DEBUG_GEOGRAPHY_OTHER); break;
                default: break;
            }
            if (!BuildConfig.UMP_TEST_DEVICE_ID.isEmpty()) db.addTestDeviceHashedId(BuildConfig.UMP_TEST_DEVICE_ID);
            pb.setConsentDebugSettings(db.build());
        }
        ConsentRequestParameters params = pb.build();
        consentUpdateSubmitted = true;
        activity.runOnUiThread(() -> consentInfo.requestConsentInfoUpdate(activity, params,
                () -> {
                    if (!ownsStartupConsent(activity, generation)
                            || !mayAcceptConsentUpdateCallback(startupFormSubmitted)) return;
                    // Claim the form before invoking UMP, including when it
                    // calls back synchronously or throws after submission.
                    startupFormOwnsConsent = true;
                    startupFormSubmitted = true;
                    startupFormDeferred = true;
                    debugConsentFallback = false;
                    tearDown();
                    notifyListeners("consentUpdated", consentStatus(), true);
                    submitDeferredStartupForm(activity, generation);
                },
                requestError -> {
                    if (!ownsStartupConsent(activity, generation)
                            || !mayAcceptConsentUpdateCallback(startupFormSubmitted)) return;
                    Log.w(TAG, "Consent info update failed");
                    consentUpdateFailed = true;
                    finishStartupConsent();
                }));
        if (canRequestAds()) initSdk();
        // Debug/test builds only: if UMP never resolves (emulator, no message configured),
        // allow TEST ad requests so development is not blocked. Release value is 0 → disabled.
        if (BuildConfig.USE_TEST_ADS && BuildConfig.DEBUG_CONSENT_FALLBACK_MS > 0) {
            mainHandler.postDelayed(() -> {
                // Fallback is ONLY for unresolved UMP in debug. A completed
                // refusal must never be overturned by a delayed timer.
                if (!ownsStartupConsent(activity, generation) || startupFormDeferred) return;
                Boolean allowed = readUmpPermission();
                if (!canUsePendingDebugFallbackForSnapshot(BuildConfig.USE_TEST_ADS,
                        BuildConfig.DEBUG_CONSENT_FALLBACK_MS, consentResolved, allowed,
                        isConsentFormBlockingAds())) return;
                Log.w(TAG, "consent unresolved after " + BuildConfig.DEBUG_CONSENT_FALLBACK_MS
                        + " ms — DEBUG fallback: allowing test ad requests");
                debugConsentFallback = true;
                consentResolved = true;
                initSdk();
                notifyListeners("consentUpdated", consentStatus(), true);
            }, BuildConfig.DEBUG_CONSENT_FALLBACK_MS);
        }
    }

    static boolean canUsePendingDebugFallback(boolean testAds, long timeoutMs,
            boolean resolved, boolean allowed) {
        return canUsePendingDebugFallback(testAds, timeoutMs, resolved, allowed, false);
    }

    static boolean canUsePendingDebugFallback(boolean testAds, long timeoutMs,
            boolean resolved, boolean allowed, boolean privacyFormOpen) {
        return !privacyFormOpen && testAds && timeoutMs > 0L && !resolved && !allowed;
    }

    static boolean canUsePendingDebugFallbackForSnapshot(boolean testAds, long timeoutMs,
            boolean resolved, Boolean allowed, boolean privacyFormOpen) {
        return allowed != null && canUsePendingDebugFallback(
                testAds, timeoutMs, resolved, allowed, privacyFormOpen);
    }

    private boolean privacyOptionsRequired() {
        // A temporarily unavailable UMP getter must not crash the UI or
        // hide an already known privacy entry. No requirement is fabricated.
        try {
            ConsentInformation info = consentInfo;
            if (info != null) {
                ConsentInformation.PrivacyOptionsRequirementStatus status =
                        info.getPrivacyOptionsRequirementStatus();
                if (status == ConsentInformation.PrivacyOptionsRequirementStatus.REQUIRED)
                    lastPrivacyRequired = true;
                else if (status == ConsentInformation.PrivacyOptionsRequirementStatus.NOT_REQUIRED)
                    lastPrivacyRequired = false;
            }
        } catch (RuntimeException unavailable) {
            Log.w(TAG, "Privacy requirement temporarily unavailable");
        }
        return lastPrivacyRequired;
    }

    private void finishStartupConsent() {
        if (startupConsentFinished) return;
        startupConsentFinished = true;
        startupFormOwnsConsent = false;
        onConsentResolved();
    }

    static boolean canOpenPrivacyOptions(boolean realStartupFinished, boolean privacyFormOpen) {
        return realStartupFinished && !privacyFormOpen;
    }

    private void onConsentResolved() {
        // The debug-only timeout is temporary. A real UMP response (including
        // a denial or a privacy-options change) supersedes it immediately.
        // Without this reset a late refusal could still allow test ad loads.
        debugConsentFallback = false;
        consentResolved = true;
        if (canRequestAds()) initSdk();
        if (!canRequestAds()) {
            // UMP callbacks run on the main thread. Invalidate the cached
            // creative and all in-flight SDK callbacks on consent withdrawal.
            tearDown();
        }
        notifyListeners("consentUpdated", consentStatus(), true);
    }

    private JSObject consentStatus() {
        JSObject o = new JSObject();
        o.put("required", privacyOptionsRequired());
        Boolean allowed = readUmpPermission();
        boolean formOpen = isConsentFormBlockingAds();
        o.put("canRequestAds", effectiveAdPermissionForSnapshot(BuildConfig.USE_TEST_ADS,
                debugConsentFallback, allowed, formOpen));
        o.put("resolved", allowed != null && consentResolved && !formOpen);
        o.put("debugFallback", allowed != null && debugConsentFallback && !formOpen);
        return o;
    }

    /** Forwards JS ad-state diagnostics to logcat (tag NativeAds). No personal data is logged. */
    @PluginMethod
    public void log(final PluginCall call) {
        String level = call.getString("level", "info");
        String msg = call.getString("message", "");
        if ("error".equals(level)) Log.e(TAG, "[js] " + msg);
        else if ("warn".equals(level)) Log.w(TAG, "[js] " + msg);
        else Log.i(TAG, "[js] " + msg);
        call.resolve();
    }

    @PluginMethod
    public void getBuildInfo(final PluginCall call) {
        JSObject o = new JSObject();
        o.put("testAds", BuildConfig.USE_TEST_ADS);
        o.put("allowUnvalidatedNetwork", BuildConfig.ALLOW_UNVALIDATED_NETWORK);
        call.resolve(o);
    }

    @PluginMethod
    public void getConsentStatus(final PluginCall call) {
        // Serialize UMP snapshot reads with the callbacks that acquire and
        // release form ownership, so JS never observes a torn grant/status.
        mainHandler.post(() -> {
            ensureConsentFlow();
            JSObject snapshot = consentStatus();
            // This authoritative read can be the first evidence of a lost
            // permission event. Do not leave a stale native creative alive.
            if (!snapshot.optBoolean("canRequestAds", false) && (nativeAd != null || loading))
                tearDown();
            call.resolve(snapshot);
        });
    }

    static boolean effectiveAdPermission(boolean useTestAds, boolean debugFallback,
            boolean umpAllowsAds) {
        return umpAllowsAds || (useTestAds && debugFallback);
    }

    static boolean effectiveAdPermission(boolean useTestAds, boolean debugFallback,
            boolean umpAllowsAds, boolean privacyFormOpen) {
        return !privacyFormOpen && effectiveAdPermission(useTestAds, debugFallback, umpAllowsAds);
    }

    // Null is a failed UMP read, not an explicit refusal or a debug grant.
    private Boolean readUmpPermission() {
        try {
            ConsentInformation info = consentInfo;
            return info != null && info.canRequestAds();
        } catch (RuntimeException unavailable) {
            Log.w(TAG, "Consent permission temporarily unavailable");
            return null;
        }
    }

    static boolean effectiveAdPermissionForSnapshot(boolean useTestAds, boolean debugFallback,
            Boolean umpAllowsAds, boolean privacyFormOpen) {
        return umpAllowsAds != null && effectiveAdPermission(useTestAds, debugFallback,
                umpAllowsAds, privacyFormOpen);
    }

    static boolean consentFormBlocksAds(boolean startupForm, boolean settingsForm) {
        return startupForm || settingsForm;
    }

    private boolean isConsentFormBlockingAds() {
        return consentFormBlocksAds(startupFormOwnsConsent, privacyFormOwner.get() != null);
    }

    private boolean canRequestAds() {
        return effectiveAdPermissionForSnapshot(BuildConfig.USE_TEST_ADS, debugConsentFallback,
                readUmpPermission(), isConsentFormBlockingAds());
    }

    // A failed form is not an affirmative consent decision. Release only
    // this form's owner, revoke temporary debug fallback, and re-publish
    // the actual current UMP permission (never synthesize a grant).
    private void failPrivacyForm(PluginCall call, String reason) {
        if (!privacyFormOwner.compareAndSet(call, null)) return;
        debugConsentFallback = false;
        if (!canRequestAds()) tearDown();
        notifyListeners("consentUpdated", consentStatus(), true);
        call.reject(reason);
    }

    @PluginMethod
    public void getPrivacyOptionsStatus(final PluginCall call) {
        mainHandler.post(() -> {
            ensureConsentFlow();
            JSObject r = new JSObject();
            r.put("required", privacyOptionsRequired());
            call.resolve(r);
        });
    }

    @PluginMethod
    public void showPrivacyOptionsForm(final PluginCall call) {
        final Activity activity = getActivity();
        if (activity == null || activity.isFinishing() || activity.isDestroyed()) {
            call.reject("NO_ACTIVITY");
            return;
        }
        activity.runOnUiThread(() -> {
            if (activity != getActivity() || activity.isFinishing() || activity.isDestroyed()
                    || !activityForeground) {
                call.reject("NO_ACTIVITY");
                return;
            }
            // Never launch a second UMP form during the real startup flow.
            ensureConsentFlow();
            if (!canOpenPrivacyOptions(startupConsentFinished, privacyFormOwner.get() != null)) {
                call.reject(startupConsentFinished ? "PRIVACY_FORM_IN_PROGRESS" : "CONSENT_STARTUP_IN_PROGRESS");
                return;
            }
            if (!privacyFormOwner.compareAndSet(null, call)) {
                call.reject("PRIVACY_FORM_IN_PROGRESS");
                return;
            }
            try {
                // Suspend requests and invalidate cached/in-flight creatives
                // before opening the privacy form. No old consent survives
                // a form that is still on screen, even in a debug build.
                debugConsentFallback = false;
                notifyListeners("consentUpdated", consentStatus(), true);
                tearDown();
                UserMessagingPlatform.showPrivacyOptionsForm(activity, formError -> {
                    // Reject a stale/double callback without changing the
                    // newer activity's UMP state.
                    if (privacyFormOwner.get() != call) return;
                    if (activity != getActivity() || activity.isFinishing() || activity.isDestroyed()) {
                        failPrivacyForm(call, "NO_ACTIVITY");
                        return;
                    }
                    if (formError != null) {
                        Log.w(TAG, "privacy options form unavailable");
                        failPrivacyForm(call, "PRIVACY_FORM_UNAVAILABLE");
                        return;
                    }
                    if (!privacyFormOwner.compareAndSet(call, null)) return;
                    // An explicit privacy choice supersedes a previous
                    // failed startup update; don't replay it on reconnect.
                    consentUpdateFailed = false;
                    onConsentResolved();
                    call.resolve(consentStatus());
                });
            } catch (RuntimeException ignored) {
                failPrivacyForm(call, "PRIVACY_FORM_UNAVAILABLE");
            }
        });
    }


    // ── Connectivity (event driven, no polling, no location permission) ──────
    private void registerNetworkCallback() {
        ConnectivityManager cm = (ConnectivityManager) getContext().getSystemService(Context.CONNECTIVITY_SERVICE);
        if (cm == null || netCallback != null) return;
        netCallback = new ConnectivityManager.NetworkCallback() {
            private void changed() {
                // Serialize event delivery with Activity lifecycle and
                // reject queued callbacks from a retired registration.
                mainHandler.post(() -> {
                    if (netCallback == this) emitNetwork();
                });
            }
            @Override public void onAvailable(Network network) { changed(); }
            @Override public void onLost(Network network) { changed(); }
            @Override public void onCapabilitiesChanged(Network network, NetworkCapabilities caps) { changed(); }
        };
        try {
            cm.registerDefaultNetworkCallback(netCallback);
        } catch (Exception e) {
            netCallback = null;
        }
    }

    private JSObject readNetwork() {
        String status = "none";
        String transport = "none";
        ConnectivityManager cm = (ConnectivityManager) getContext().getSystemService(Context.CONNECTIVITY_SERVICE);
        if (cm != null) {
            Network active = cm.getActiveNetwork();
            NetworkCapabilities caps = active == null ? null : cm.getNetworkCapabilities(active);
            if (caps != null) {
                if (caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI)) transport = "wifi";
                else if (caps.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR)) transport = "cellular";
                else if (caps.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET)) transport = "ethernet";
                else transport = "other";
                boolean internet = caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET);
                boolean validated = caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED);
                if (internet && validated) status = "online";
                else if (internet && BuildConfig.ALLOW_UNVALIDATED_NETWORK) status = "online"; // SDK decides; failures back off
                else status = "unvalidated";
            }
        }
        JSObject o = new JSObject();
        o.put("status", status);
        o.put("transport", transport);
        return o;
    }

    private void emitNetwork() {
        JSObject o = readNetwork();
        String key = o.getString("status") + "/" + o.getString("transport");
        if (!key.equals(lastNetKey)) {
            lastNetKey = key;
            notifyListeners("networkChanged", o);
        }
        // The first online callback can precede the UMP failure callback.
        // Later capabilities events with the same network key must still
        // reach the existing bounded one-attempt recovery admission.
        if ("online".equals(o.getString("status"))) retryFailedConsentUpdate(true);
    }

    @PluginMethod
    public void getNetworkState(final PluginCall call) {
        call.resolve(readNetwork());
    }

    // ── Loading ─────────────────────────────────────────────────────────────
    /** Read-only reconciliation for a missed SDK callback. Only retire a
     * stale loader after the SDK itself reports that it is no longer loading.
     * A still-active SDK request must never be replaced by a parallel one. */
    @PluginMethod
    public void getAdStatus(final PluginCall call) {
        mainHandler.post(() -> {
            discardExpiredAd();
            if (loading && activeLoader != null &&
                    android.os.SystemClock.elapsedRealtime() - activeLoaderStartedAt
                            >= LOADER_RECOVERY_AGE_MS) {
                try {
                    if (!activeLoader.isLoading()) {
                        loading = false;
                        activeLoader = null;
                        activeLoaderStartedAt = 0;
                        requestEpoch.invalidate();
                    }
                } catch (RuntimeException ignored) {
                    // Unknown SDK state is not permission to start a new load.
                }
            }
            JSObject result = new JSObject();
            boolean allowed = canRequestAds();
            // A missed UMP event must not retain a previously permitted
            // creative or in-flight request after authoritative denial.
            if (!allowed && (nativeAd != null || loading)) tearDown();
            result.put("status", !allowed ? "CONSENT_BLOCKED"
                    : nativeAd != null ? "LOADED" : loading ? "LOADING" : "IDLE");
            call.resolve(result);
        });
    }

    @PluginMethod
    public void loadAd(final PluginCall call) {
        // Serialize admission, teardown and Google callbacks on the UI thread.
        // Two bridge calls must not both pass the loading check.
        mainHandler.post(() -> loadAdOnMain(call));
    }

    static String blockedConsentReason(Boolean permission, boolean resolved, boolean formOpen) {
        return permission != null && resolved && !formOpen ? "CONSENT_REQUIRED" : "CONSENT_PENDING";
    }

    private void loadAdOnMain(final PluginCall call) {
        ensureConsentFlow();
        final String prodId = call.getString("adId");
        if (prodId == null || prodId.isEmpty()) {
            call.reject("adId is required");
            return;
        }
        JSObject ret = new JSObject();
        if (!canRequestAds()) {
            // Admission can discover a missed revocation before the status
            // event arrives. Retire any old creative/request immediately.
            if (nativeAd != null || loading) tearDown();
            ret.put("started", false);
            ret.put("reason", blockedConsentReason(readUmpPermission(), consentResolved, isConsentFormBlockingAds()));
            call.resolve(ret);
            return;
        }
        final Activity activity = getActivity();
        if (activity == null || activity.isFinishing() || activity.isDestroyed()
                || !activityForeground) {
            ret.put("started", false);
            ret.put("reason", "NO_ACTIVITY");
            call.resolve(ret);
            return;
        }
        discardExpiredAd();
        if (nativeAd != null) {
            ret.put("started", false);
            ret.put("reason", "ALREADY_LOADED");
            call.resolve(ret);
            notifyListeners("adLoaded", new JSObject());
            return;
        }
        if (loading) {
            ret.put("started", false);
            ret.put("reason", "LOAD_IN_PROGRESS");
            call.resolve(ret);
            return;
        }
        final String adId = NativeAdUnitPolicy.select(BuildConfig.USE_TEST_ADS, prodId);
        loading = true;
        final long token = requestEpoch.begin();
        ret.put("started", true);
        call.resolve(ret);

        activity.runOnUiThread(() -> {
            // Google requires consent BEFORE SDK initialization. Retest it
            // after asynchronous initialization, in case it was withdrawn.
            final Runnable startRequest = () -> {
                if (!loading || !requestEpoch.isCurrent(token)) return;
                Activity current = getActivity();
                if (current != activity || current.isDestroyed() || current.isFinishing()
                        || !activityForeground) {
                    reportAdFailure(-1002, "ACTIVITY_UNAVAILABLE");
                    return;
                }
                if (retireBlockedAdRequest(consentStatus())) return;
                try {
                    AdLoader loader = new AdLoader.Builder(current, adId)
                            .forNativeAd(ad -> {
                                if (!requestEpoch.isCurrent(token)) {
                                    ad.destroy();
                                    return;
                                }
                                loading = false;
                                activeLoader = null;
                                activeLoaderStartedAt = 0;
                                requestEpoch.invalidate();
                                Activity a = getActivity();
                                if (a != activity || a.isDestroyed() || a.isFinishing()) {
                                    ad.destroy();
                                    reportAdFailure(-1002, "ACTIVITY_UNAVAILABLE");
                                    return;
                                }
                                if (!canRequestAds()) {
                                    // User could withdraw consent while an ad loads.
                                    ad.destroy();
                                    notifyListeners("consentUpdated", consentStatus(), true);
                                    return;
                                }
                                if (nativeAd != null) nativeAd.destroy();
                                nativeAd = ad;
                                nativeAdLoadedAt = android.os.SystemClock.elapsedRealtime();
                                mainHandler.removeCallbacks(expireCachedAd);
                                mainHandler.postDelayed(expireCachedAd, NativeAdCacheLifetime.MAX_AGE_MS);
                                try {
                                    bindAd();
                                    notifyListeners("adLoaded", new JSObject());
                                } catch (RuntimeException ignored) {
                                    tearDown();
                                    reportAdFailure(-1004, "AD_BIND_FAILED");
                                }
                            })
                            .withAdListener(new AdListener() {
                                @Override
                                public void onAdFailedToLoad(LoadAdError error) {
                                    if (!requestEpoch.isCurrent(token)) return;
                                    Log.w(TAG, "native ad failed: " + error.getCode() + " " + error.getMessage());
                                    reportAdFailure(error.getCode(), error.getMessage(),
                                            error.getCode() == AdRequest.ERROR_CODE_NO_FILL);
                                }
                            })
                            .withNativeAdOptions(new NativeAdOptions.Builder()
                                    .setAdChoicesPlacement(NativeAdOptions.ADCHOICES_TOP_RIGHT)
                                    .setMediaAspectRatio(NativeAdOptions.NATIVE_MEDIA_ASPECT_RATIO_ANY)
                                    .build())
                            .build();
                    activeLoader = loader;
                    activeLoaderStartedAt = android.os.SystemClock.elapsedRealtime();
                    loader.loadAd(new AdRequest.Builder().build());
                } catch (Throwable t) {
                    reportAdFailure(-1, "AD_LOADER_EXCEPTION");
                    Log.w(TAG, "AdLoader creation or load failed", t);
                }
            };

            if (sdkGate.isReady()) {
                startRequest.run();
            } else {
                // Do not report an ad as 'loading forever' after a failed
                // SDK startup. The JS ad loader will receive adFailed and
                // retry safely, without changing the native tile or menu.
                sdkGate.await(startRequest);
                initSdk();
                mainHandler.postDelayed(() -> {
                    if (requestEpoch.isCurrent(token) && sdkGate.expire(startRequest)) {
                        sdkGate.retireInitialization();
                        Log.w(TAG, "Mobile Ads SDK initialization deadline exceeded");
                        reportAdFailure(-1003, "SDK_INIT_TIMEOUT");
                    }
                }, SDK_INIT_TIMEOUT_MS);
            }
        });
    }

    // ── Overlay placement ───────────────────────────────────────────────────
    @PluginMethod
    public void setBounds(final PluginCall call) {
        final Activity activity = getActivity();
        if (activity == null) {
            call.resolve();
            return;
        }
        final double x = call.getDouble("x", 0.0);
        final double y = call.getDouble("y", 0.0);
        final double w = call.getDouble("width", 0.0);
        final double h = call.getDouble("height", 0.0);
        final double clipTop = call.getDouble("clipTop", 0.0);
        final double clipBottom = call.getDouble("clipBottom", 0.0);
        final boolean visible = call.getBoolean("visible", true);
        final String label = call.getString("label", "Ad");
        final JSObject colors = call.getObject("colors", new JSObject());

        activity.runOnUiThread(() -> {
            JSObject res = new JSObject();
            discardExpiredAd();
            if (activity != getActivity() || !activityForeground
                    || activity.isFinishing() || activity.isDestroyed()) {
                if (clipFrame != null) clipFrame.setVisibility(View.GONE);
                res.put("shown", false);
                res.put("reason", "HIDDEN");
                call.resolve(res);
                return;
            }
            if (!canRequestAds()) {
                if (nativeAd != null || loading) tearDown();
                else if (clipFrame != null) clipFrame.setVisibility(View.GONE);
                res.put("shown", false);
                res.put("reason", "CONSENT_REQUIRED");
                call.resolve(res);
                return;
            }
            if (nativeAd == null) {
                if (clipFrame != null) clipFrame.setVisibility(View.GONE);
                res.put("shown", false);
                res.put("reason", "NO_AD");
                call.resolve(res);
                return;
            }
            ensureViews(activity);
            if (clipFrame == null || adView == null) {
                // WebView hierarchy not ready yet — JS re-sends bounds on the next frame/event.
                res.put("shown", false);
                res.put("reason", "VIEW_NOT_READY");
                call.resolve(res);
                return;
            }
            if (!visible || w <= 0 || h <= 0 || clipBottom <= clipTop) {
                clipFrame.setVisibility(View.GONE);
                res.put("shown", false);
                res.put("reason", "HIDDEN");
                call.resolve(res);
                return;
            }
            WebView webView = getBridge() == null ? null : getBridge().getWebView();
            if (webView == null || webView.getWidth() <= 0 || webView.getHeight() <= 0) {
                clipFrame.setVisibility(View.GONE);
                res.put("shown", false);
                res.put("reason", "WEBVIEW_NOT_READY");
                call.resolve(res);
                return;
            }
            float d = activity.getResources().getDisplayMetrics().density;
            if (d <= 0f) d = 1f;
            NativeAdOverlayGeometry.Clip clip = NativeAdOverlayGeometry.calculate(
                    x, y, w, h, clipTop, clipBottom,
                    webView.getWidth() / d, webView.getHeight() / d);
            if (clip == null) {
                // A scrolled-away ad must not create a touch-blocking layer.
                clipFrame.setVisibility(View.GONE);
                res.put("shown", false);
                res.put("reason", "OUTSIDE_VISIBLE_AD_SLOT");
                call.resolve(res);
                return;
            }

            applyColors(colors);
            badgeView.setText(label);

            // IMPORTANT: the native overlay must cover ONLY the ad's actual
            // visible tile, not the full scroll viewport. A full-width,
            // full-height sibling layer covered gallery cards whenever the
            // three-dot popup was closed. Opening the popup hid that layer
            // and made all cards reappear, despite the gallery DOM being intact.
            int frameWidth = Math.round((float) (clip.width * d));
            int frameHeight = Math.round((float) (clip.height * d));
            if (frameWidth <= 0 || frameHeight <= 0) {
                clipFrame.setVisibility(View.GONE);
                res.put("shown", false);
                res.put("reason", "AD_SLOT_TOO_SMALL");
                call.resolve(res);
                return;
            }
            ViewGroup.LayoutParams lp = clipFrame.getLayoutParams();
            lp.width = frameWidth;
            lp.height = frameHeight;
            clipFrame.setLayoutParams(lp);
            clipFrame.setX(webView.getX() + Math.round((float) (clip.left * d)));
            clipFrame.setY(webView.getY() + Math.round((float) (clip.top * d)));

            // Keep the ad full-size *inside* the clipped tile. Negative
            // margins preserve scroll cropping at sticky headers / bottom
            // navigation without covering neighboring gallery cards.
            FrameLayout.LayoutParams ap = new FrameLayout.LayoutParams(
                    Math.round((float) (w * d)), Math.round((float) (h * d)));
            ap.leftMargin = Math.round((float) (clip.adOffsetX * d));
            ap.topMargin = Math.round((float) (clip.adOffsetY * d));
            adView.setLayoutParams(ap);
            clipFrame.setVisibility(View.VISIBLE);
            clipFrame.bringToFront();
            res.put("shown", true);
            call.resolve(res);
        });
    }

    @PluginMethod
    public void hide(final PluginCall call) {
        mainHandler.post(() -> {
            if (clipFrame != null) clipFrame.setVisibility(View.GONE);
            // Acknowledge the command only after applying it.
            call.resolve();
        });
    }

    @PluginMethod
    public void destroy(final PluginCall call) {
        mainHandler.post(() -> {
            tearDown();
            call.resolve();
        });
    }

    @Override
    protected void handleOnPause() {
        activityForeground = false;
        if (clipFrame != null) clipFrame.setVisibility(View.GONE);
        super.handleOnPause();
    }

    @Override
    protected void handleOnResume() {
        super.handleOnResume();
        activityForeground = true;
        // A failed initial connectivity registration may recover on resume.
        registerNetworkCallback();
        // UMP may change while JS is suspended. Refresh its authoritative
        // status before a cached creative can be placed again. Do not start
        // the initial consent flow just because the gallery resumes.
        if (consentFlowStarted.get()) {
            submitDeferredStartupForm(getActivity(), consentGeneration);
            if (consentUpdateFailed && !consentRecoveryUsed) {
                try { retryFailedConsentUpdate("online".equals(readNetwork().getString("status"))); }
                catch (RuntimeException unavailable) { Log.w(TAG, "Consent recovery network unavailable"); }
            }
            if (!canRequestAds()) tearDown();
            notifyListeners("consentUpdated", consentStatus(), true);
        }
        // Do not show automatically: the current gallery slot must send
        // fresh bounds after navigation or foreground restoration.
        discardExpiredAd();
    }

    @Override
    protected void handleOnDestroy() {
        consentGeneration++;
        startupFormDeferred = false;
        startupFormOwnsConsent = false;
        PluginCall retiredPrivacyCall = privacyFormOwner.getAndSet(null);
        if (retiredPrivacyCall != null) retiredPrivacyCall.reject("NO_ACTIVITY");
        sdkGate.retireInitialization();
        sdkGate.clear();
        loading = false;
        mainHandler.removeCallbacksAndMessages(null);
        ConnectivityManager.NetworkCallback oldCallback = netCallback;
        netCallback = null;
        if (oldCallback != null) {
            ConnectivityManager cm = (ConnectivityManager) getContext().getSystemService(Context.CONNECTIVITY_SERVICE);
            try { if (cm != null) cm.unregisterNetworkCallback(oldCallback); } catch (Exception ignored) {}
        }
        tearDown();
    }

    // ── View construction ───────────────────────────────────────────────────
    private int dp(Activity a, float v) {
        return Math.round(TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v,
                a.getResources().getDisplayMetrics()));
    }

    private void ensureViews(Activity activity) {
        if (clipFrame != null) return;
        WebView webView = getBridge().getWebView();
        if (webView == null || !(webView.getParent() instanceof ViewGroup)) return;
        ViewGroup parent = (ViewGroup) webView.getParent();

        clipFrame = new FrameLayout(activity);
        clipFrame.setClipChildren(true);
        clipFrame.setClipToPadding(true);
        clipFrame.setVisibility(View.GONE);

        adView = new NativeAdView(activity);
        // Square single-cell card (matches a folder tile): media on top, text below.
        LinearLayout row = new LinearLayout(activity);
        row.setOrientation(LinearLayout.VERTICAL);
        row.setPadding(dp(activity, 8), dp(activity, 8), dp(activity, 8), dp(activity, 8));

        mediaView = new MediaView(activity);
        mediaView.setImageScaleType(ImageView.ScaleType.CENTER_CROP);
        LinearLayout.LayoutParams mp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f);
        mp.bottomMargin = dp(activity, 6);
        row.addView(mediaView, mp);

        LinearLayout col = new LinearLayout(activity);
        col.setOrientation(LinearLayout.VERTICAL);
        row.addView(col, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));

        LinearLayout top = new LinearLayout(activity);
        top.setOrientation(LinearLayout.HORIZONTAL);
        top.setGravity(Gravity.CENTER_VERTICAL);
        // Leave room on the right for the SDK-drawn AdChoices icon.
        top.setPadding(0, 0, dp(activity, 18), 0);
        col.addView(top, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));

        badgeView = new TextView(activity);
        badgeView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 9);
        badgeView.setTypeface(Typeface.DEFAULT_BOLD);
        badgeView.setPadding(dp(activity, 5), dp(activity, 1), dp(activity, 5), dp(activity, 1));
        top.addView(badgeView);

        iconView = new ImageView(activity);
        LinearLayout.LayoutParams ip = new LinearLayout.LayoutParams(dp(activity, 18), dp(activity, 18));
        ip.leftMargin = dp(activity, 6);
        top.addView(iconView, ip);

        advertiserView = new TextView(activity);
        advertiserView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 10);
        advertiserView.setMaxLines(1);
        advertiserView.setEllipsize(TextUtils.TruncateAt.END);
        LinearLayout.LayoutParams avp = new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f);
        avp.leftMargin = dp(activity, 6);
        top.addView(advertiserView, avp);

        headlineView = new TextView(activity);
        headlineView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12);
        headlineView.setTypeface(Typeface.DEFAULT_BOLD);
        headlineView.setMaxLines(1);
        headlineView.setEllipsize(TextUtils.TruncateAt.END);
        LinearLayout.LayoutParams hp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        hp.topMargin = dp(activity, 2);
        col.addView(headlineView, hp);

        bodyView = new TextView(activity);
        bodyView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 10);
        bodyView.setMaxLines(1);
        bodyView.setEllipsize(TextUtils.TruncateAt.END);
        col.addView(bodyView, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));

        ctaView = new Button(activity);
        ctaView.setAllCaps(false);
        ctaView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11);
        ctaView.setMinHeight(0);
        ctaView.setMinimumHeight(0);
        ctaView.setMinWidth(0);
        ctaView.setMinimumWidth(0);
        ctaView.setMaxLines(1);
        ctaView.setPadding(dp(activity, 8), dp(activity, 2), dp(activity, 8), dp(activity, 2));
        LinearLayout.LayoutParams cp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(activity, 26));
        cp.topMargin = dp(activity, 4);
        col.addView(ctaView, cp);

        adView.addView(row, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        adView.setMediaView(mediaView);
        adView.setHeadlineView(headlineView);
        adView.setBodyView(bodyView);
        adView.setIconView(iconView);
        adView.setAdvertiserView(advertiserView);
        adView.setCallToActionView(ctaView);

        clipFrame.addView(adView);
        parent.addView(clipFrame, new ViewGroup.LayoutParams(0, 0));
        clipFrame.setElevation(webView.getElevation() + dp(activity, 4));
        clipFrame.setTranslationZ(webView.getTranslationZ() + 1f);
        clipFrame.bringToFront();
        bindAd();
    }

    /** Binds only assets supplied by the ad; optional assets are hidden when absent. */
    private void bindAd() {
        if (adView == null || nativeAd == null) return;
        headlineView.setText(nativeAd.getHeadline());

        String body = nativeAd.getBody();
        bodyView.setText(body == null ? "" : body);
        bodyView.setVisibility(body == null ? View.INVISIBLE : View.VISIBLE);

        String advertiser = nativeAd.getAdvertiser();
        advertiserView.setText(advertiser == null ? "" : advertiser);
        advertiserView.setVisibility(advertiser == null ? View.GONE : View.VISIBLE);

        String cta = nativeAd.getCallToAction();
        ctaView.setText(cta == null ? "" : cta);
        ctaView.setVisibility(cta == null ? View.GONE : View.VISIBLE);

        if (nativeAd.getIcon() != null) {
            iconView.setImageDrawable(nativeAd.getIcon().getDrawable());
            iconView.setVisibility(View.VISIBLE);
        } else {
            iconView.setVisibility(View.GONE);
        }

        if (nativeAd.getMediaContent() != null) {
            mediaView.setMediaContent(nativeAd.getMediaContent());
            mediaView.setVisibility(View.VISIBLE);
        } else {
            mediaView.setVisibility(View.GONE);
        }
        adView.setNativeAd(nativeAd);
    }

    private int parseColor(JSObject colors, String key, int fallback) {
        String v = colors.getString(key);
        if (v == null) return fallback;
        try {
            return Color.parseColor(v);
        } catch (IllegalArgumentException e) {
            return fallback;
        }
    }

    private void applyColors(JSObject colors) {
        Activity a = getActivity();
        if (a == null) return;
        int surface = parseColor(colors, "surface", Color.parseColor("#1C1C1E"));
        int border = parseColor(colors, "border", Color.parseColor("#2C2C2E"));
        int fg = parseColor(colors, "foreground", Color.WHITE);
        int muted = parseColor(colors, "muted", Color.GRAY);
        int accent = parseColor(colors, "accent", Color.parseColor("#0A84FF"));
        int accentFg = parseColor(colors, "accentForeground", Color.WHITE);

        GradientDrawable bg = new GradientDrawable();
        bg.setColor(surface);
        bg.setCornerRadius(dp(a, 24));
        bg.setStroke(Math.max(1, dp(a, 1)), border);
        adView.setBackground(bg);
        adView.setClipToOutline(true);

        GradientDrawable badge = new GradientDrawable();
        badge.setColor(accent);
        badge.setCornerRadius(dp(a, 4));
        badgeView.setBackground(badge);
        badgeView.setTextColor(accentFg);

        headlineView.setTextColor(fg);
        bodyView.setTextColor(muted);
        advertiserView.setTextColor(muted);

        GradientDrawable btn = new GradientDrawable();
        btn.setColor(accent);
        btn.setCornerRadius(dp(a, 15));
        ctaView.setBackground(btn);
        ctaView.setTextColor(accentFg);
    }

    private void tearDown() {
        mainHandler.removeCallbacks(expireCachedAd);
        nativeAdLoadedAt = -1;
        requestEpoch.invalidate();
        sdkGate.clear();
        if (clipFrame != null && clipFrame.getParent() instanceof ViewGroup) {
            ((ViewGroup) clipFrame.getParent()).removeView(clipFrame);
        }
        if (adView != null) adView.destroy();
        if (nativeAd != null) nativeAd.destroy();
        clipFrame = null;
        adView = null;
        badgeView = headlineView = bodyView = advertiserView = null;
        iconView = null;
        ctaView = null;
        mediaView = null;
        boolean had = nativeAd != null;
        nativeAd = null;
        loading = false;
        activeLoader = null;
        activeLoaderStartedAt = 0;
        if (had) notifyListeners("adGone", new JSObject());
    }
}
