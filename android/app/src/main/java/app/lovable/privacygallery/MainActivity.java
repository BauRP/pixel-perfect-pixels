package app.lovable.privacygallery;

import android.content.Intent;
import android.graphics.Color;
import android.graphics.Bitmap;
import android.graphics.Rect;
import android.content.res.Configuration;
import androidx.core.view.ViewCompat;
import android.os.Bundle;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.webkit.WebView;
import android.webkit.WebViewRenderProcess;
import android.webkit.WebViewRenderProcessClient;
import android.util.Log;
import android.view.Window;
import android.view.PixelCopy;
import android.view.WindowManager;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;
import androidx.core.graphics.Insets;
import androidx.core.view.WindowInsetsCompat;

import androidx.annotation.Nullable;
import androidx.core.view.WindowCompat;

import com.getcapacitor.BridgeActivity;
import com.getcapacitor.JSObject;

/**
 * Nova Gallery — native shell. Native AdMob ads respect user consent.
 */
public class MainActivity extends BridgeActivity {

    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private boolean attemptedLocalBootRecovery = false;
    private boolean startupProbePending;
    private boolean automaticStartupRecreationUsed;
    private boolean startupRecreationInProgress;
    private boolean everAcceptedGalleryLayout;
    private boolean startupUserInteracted;
    private boolean unpaintedLayoutProbeUsed;
    private long missingTabsGeneration = -1L;
    private String missingTabsLayout;
    private long uniformSampleGeneration = -1L;
    private String uniformSampleLayout;
    private boolean uniformConfirmationUsed;
    private static final String STARTUP_RECREATED = "nova.startup.recreated";
    private boolean bootRecoveryAwaitingFocus = false;
    private boolean bootFallbackAwaitingFocus = false;
    private volatile boolean galleryUiReady = false;
    private boolean currentLayoutValid = false;
    private volatile JSObject latestUiLayout;
    private String lastLayoutIssue = "";

    public JSObject getLatestUiLayout() {
        return latestUiLayout;
    }
    private final Runnable localBootRecovery = this::recoverStalledLocalBoot;
    private final Runnable nativeBootFallback = this::showNativeBootFallback;
    private FrameLayout bootRecoveryView;
    private boolean confirmedBlankRecovery;
    private boolean manualRetryInProgress;
    private WebView recoveryWebView;
    private int recoveryWebAccessibility;
    private boolean softwarePaintRetryAttempted = false;
    private boolean initialPaintVerified = false;
    // A missing/failed PixelCopy callback must not leave an accepted
    // startup document without a user-controlled way to retry. This small
    // native control is separate from a confirmed-blank full-screen overlay.
    private Button unverifiedPaintRetry;
    private final Runnable unverifiedPaintDeadline = this::offerUnverifiedPaintRetry;
    // PixelCopy is asynchronous. A screenshot from before a rotation,
    // permission dialog or focus change cannot authorize a recovery reload.
    private volatile long paintWindowGeneration;
    // Lifecycle ownership and paint validity are independent. Negative
    // intermediate geometry retires a PixelCopy sample, not the next
    // queued valid layout in the same actual window.
    // Process-wide identity also survives replacement of the Activity.
    private static final java.util.concurrent.atomic.AtomicLong NEXT_LAYOUT_WINDOW =
            new java.util.concurrent.atomic.AtomicLong();
    private volatile long layoutWindowGeneration = NEXT_LAYOUT_WINDOW.incrementAndGet();

    long getLayoutWindowGeneration() {
        return layoutWindowGeneration;
    }

    private void retireWindowGeneration() {
        layoutWindowGeneration = NEXT_LAYOUT_WINDOW.incrementAndGet();
        paintWindowGeneration++;
    }
    /** Existing bounded reloads must not retain proof from the old document. */
    private void retireBootDocument() {
        retireUnverifiedPaintRetry();
        retireWindowGeneration();
        galleryUiReady = false;
        currentLayoutValid = false;
        latestUiLayout = null;
        lastLayoutIssue = "";
        cancelPaintVerification();
        // A bounded automatic reload is a new startup document. Its first
        // frame must not inherit an exhausted sampling deadline from the
        // failed document. Do not renew on focus, resize or layout events.
        paintAttemptStartedAt = BootRecoveryPolicy.nextPaintAttemptStart(
                paintAttemptStartedAt, SystemClock.elapsedRealtime(), initialPaintVerified);
        // Keep transient copy retry allowance Activity-wide; a reload
        // never grants additional automatic recovery attempts.
    }
    private boolean paintCopyPending;
    private boolean transientPaintRetryUsed;
    private boolean paintPrerequisiteRetryUsed;
    private boolean missingTabsConfirmationUsed;
    private boolean legacyUnpaintedRedrawUsed;
    private boolean aospSettingsConfirmationUsed;
    private long aospSettingsNegativeGeneration = -1L;
    private String aospSettingsNegativeLayout;
    private String aospSettingsNegativeUrl;
    private String startupWebViewProvider;
    private String startupWebViewVersion;
    private boolean activityResumed;
    private Boolean lastReportedWindowFocus;
    private long paintAttemptStartedAt = SystemClock.elapsedRealtime();
    private boolean paintVerificationScheduled;
    private final Runnable verifyPaint = () -> {
        paintVerificationScheduled = false;
        verifyWindowPaint();
    };

    private void cancelPaintVerification() {
        mainHandler.removeCallbacks(verifyPaint);
        paintVerificationScheduled = false;
    }

    /**
     * PixelCopy samples are transient, never persisted and never transmit
     * pixels. They distinguish actual visible UI from a WebView that claims
     * DOM readiness while the Android GPU compositor is solid black/white.
     */
    private static Insets paintSystemInsets(View decor) {
        WindowInsetsCompat window = ViewCompat.getRootWindowInsets(decor);
        if (window == null) return null;
        return window.getInsets(WindowInsetsCompat.Type.statusBars()
                | WindowInsetsCompat.Type.navigationBars()
                | WindowInsetsCompat.Type.displayCutout()
                | WindowInsetsCompat.Type.captionBar());
    }

    /** A transiently unavailable window measurement is not a blank image.
     * Allow one bounded prerequisite recheck independently of PixelCopy's
     * existing transient copy retry. Never renew it on focus or reload. */
    private void retryPaintPrerequisites() {
        if (!BootRecoveryPolicy.canRetryPaintPrerequisites(paintPrerequisiteRetryUsed,
                currentLayoutValid, initialPaintVerified, activityResumed && hasWindowFocus(),
                SystemClock.elapsedRealtime() - paintAttemptStartedAt)) return;
        paintPrerequisiteRetryUsed = true;
        schedulePaintVerification();
    }

    /** Non-destructive redraw of the same attached WebView after actual
     * negative pixel evidence. Never grant a new reload/recreation budget. */
    private void redrawLegacyUnpaintedWindow(WebView web) {
        if (!web.isAttachedToWindow() ||
                !BootRecoveryPolicy.canRedrawLegacyUnpaintedWindow(
                        Build.VERSION.SDK_INT, isEmulatorRuntime(), legacyUnpaintedRedrawUsed,
                        currentLayoutValid, initialPaintVerified, activityResumed && hasWindowFocus(),
                        web.getUrl(), SystemClock.elapsedRealtime() - paintAttemptStartedAt)) return;
        legacyUnpaintedRedrawUsed = true;
        try {
            web.requestLayout();
            web.postInvalidate();
            Log.i("NovaGalleryBoot", "Legacy unpainted WebView redraw requested");
        } catch (RuntimeException unavailable) {
            Log.w("NovaGalleryBoot", "Legacy WebView redraw unavailable");
        }
        // Sample the actual resulting pixels within the existing deadline.
        schedulePaintVerification();
    }

    /** Two matching real blank Settings frames on the reproduced AOSP74
     * provider may switch the same WebView to software in place. Unlike
     * startup reload this never loses Settings, locale or pending edits.
     * Share the existing software retry budget and never repeat the switch. */
    private void recoverAospSettingsRaster(WebView web, String sampledUrl,
            long generation, String layoutSignature) {
        if (web.getLayerType() == View.LAYER_TYPE_SOFTWARE || !web.isAttachedToWindow()
                || !BootRecoveryPolicy.canRecoverAospSettingsRaster(
                    Build.VERSION.SDK_INT, isEmulatorRuntime(), startupWebViewProvider,
                    startupWebViewVersion, softwarePaintRetryAttempted,
                    galleryUiReady && currentLayoutValid, initialPaintVerified,
                    activityResumed && hasWindowFocus(), sampledUrl, web.getUrl(),
                    SystemClock.elapsedRealtime() - paintAttemptStartedAt)) return;
        if (!BootRecoveryPolicy.sameNegativePaintEvidence(aospSettingsNegativeGeneration,
                generation, aospSettingsNegativeLayout, layoutSignature)
                || !sampledUrl.equals(aospSettingsNegativeUrl)) {
            aospSettingsNegativeGeneration = generation;
            aospSettingsNegativeLayout = layoutSignature;
            aospSettingsNegativeUrl = sampledUrl;
            if (!aospSettingsConfirmationUsed) {
                aospSettingsConfirmationUsed = true;
                schedulePaintVerification();
            }
            return;
        }
        softwarePaintRetryAttempted = true;
        try {
            web.setLayerType(View.LAYER_TYPE_SOFTWARE, null);
            web.requestLayout();
            web.postInvalidate();
            Log.w("NovaGalleryBoot", "AOSP74 blank Settings: one in-place software raster recovery");
        } catch (RuntimeException unavailable) {
            Log.w("NovaGalleryBoot", "AOSP74 Settings raster recovery unavailable");
        }
        schedulePaintVerification();
    }

    private void verifyWindowPaint() {
        // A validly painted launch ends diagnostics permanently for this
        // Activity. NEVER reload a user-opened black photo or video because
        // its pixels resemble a blank startup window.
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O || isFinishing() || isDestroyed()
                || initialPaintVerified || SystemClock.elapsedRealtime() - paintAttemptStartedAt > 45_000L
                || !BootRecoveryPolicy.canSamplePaint(galleryUiReady, currentLayoutValid)
                || bootRecoveryView != null || !activityResumed || !hasWindowFocus() || paintCopyPending) return;
        View decor = getWindow().getDecorView();
        if (decor.getWidth() < 100 || decor.getHeight() < 100) {
            retryPaintPrerequisites();
            return;
        }
        final int sourceWidth = decor.getWidth();
        final int sourceHeight = decor.getHeight();
        final long generation = paintWindowGeneration;
        final int width = Math.min(360, sourceWidth);
        final int height = Math.max(100,
                Math.round((float) width * sourceHeight / sourceWidth));
        // The system bars can occupy substantially more than the old
        // percentage crop in landscape, split-screen or captioned windows.
        // Never certify a blank gallery from contrast in Android's own UI.
        final Insets sampledInsets = paintSystemInsets(decor);
        if (sampledInsets == null) {
            retryPaintPrerequisites();
            return;
        }
        final Rect galleryPixels = RenderedSurfaceProbe.gallerySampleBounds(
                width, height, sourceWidth, sourceHeight,
                sampledInsets.left, sampledInsets.top,
                sampledInsets.right, sampledInsets.bottom);
        if (galleryPixels == null) {
            // No usable sample, not proven blank. Insets may be transiently
            // too large while the newly attached window finishes layout.
            retryPaintPrerequisites();
            return;
        }
        final JSObject sampledLayout = latestUiLayout;
        final WebView sampledWeb = getBridge() == null ? null : getBridge().getWebView();
        final String sampledUrl = sampledWeb == null ? null : sampledWeb.getUrl();
        final Rect navigationPixels;
        if (sampledLayout != null && sampledWeb != null) {
            int[] webLocation = new int[2], decorLocation = new int[2];
            sampledWeb.getLocationInWindow(webLocation);
            decor.getLocationInWindow(decorLocation);
            int webLeft = webLocation[0] - decorLocation[0], webTop = webLocation[1] - decorLocation[1];
            Rect webBounds = new Rect(webLeft, webTop, webLeft + sampledWeb.getWidth(),
                    webTop + sampledWeb.getHeight());
            navigationPixels = RenderedSurfaceProbe.navigationSampleBounds(width, height,
                    sourceWidth, sourceHeight, webBounds,
                    layoutNumber(sampledLayout, "viewportWidth"), layoutNumber(sampledLayout, "viewportHeight"),
                    layoutNumber(sampledLayout, "minLinkLeft"), layoutNumber(sampledLayout, "maxLinkRight"),
                    layoutNumber(sampledLayout, "navBottom") - layoutNumber(sampledLayout, "navHeight"),
                    layoutNumber(sampledLayout, "navInnerBottom"),
                    sampledInsets.left, sampledInsets.top, sampledInsets.right, sampledInsets.bottom);
        } else navigationPixels = null;
        Bitmap sample;
        try {
            sample = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888);
        } catch (OutOfMemoryError exhausted) {
            // Pixel evidence is optional diagnostic work. On low-heap
            // devices a failed bitmap allocation must not kill the app.
            // No pixels were acquired, so no blank/reload verdict is valid.
            Log.w("NovaGalleryBoot", "Startup pixel sample allocation unavailable");
            retryPaintPrerequisites();
            return;
        } catch (RuntimeException error) {
            // No bitmap means no frame was observed. The existing one-shot
            // prerequisite retry also covers a transient allocation failure.
            Log.w("NovaGalleryBoot", "Skipping compositor check", error);
            retryPaintPrerequisites();
            return;
        }
        paintCopyPending = true;
        try {
            PixelCopy.request(getWindow(), sample, result -> {
                paintCopyPending = false;
                try {
                    if (isFinishing() || isDestroyed() || initialPaintVerified ||
                            !BootRecoveryPolicy.canSamplePaint(galleryUiReady, currentLayoutValid)
                            || bootRecoveryView != null) return;
                    View current = getWindow().getDecorView();
                    if (!BootRecoveryPolicy.isCurrentPaintSample(generation, paintWindowGeneration,
                            sourceWidth, sourceHeight, current.getWidth(), current.getHeight(),
                            activityResumed && hasWindowFocus(), SystemClock.elapsedRealtime() - paintAttemptStartedAt)
                            || !sampledInsets.equals(paintSystemInsets(current))) {
                        // A current foreground window may still use the existing
                        // bounded startup verification, not the retired sample.
                        if (activityResumed && hasWindowFocus() && SystemClock.elapsedRealtime() - paintAttemptStartedAt < 40_000L)
                            schedulePaintVerification();
                        return;
                    }
                    if (result != PixelCopy.SUCCESS) {
                        // A surface without a queued buffer is not a proven
                        // black frame. A single bounded recheck of the current
                        // window is allowed, never a reload on this error.
                        boolean transientFailure = result == PixelCopy.ERROR_SOURCE_NO_DATA
                                || result == PixelCopy.ERROR_TIMEOUT;
                        if (BootRecoveryPolicy.canRetryPaintCopy(transientFailure,
                                transientPaintRetryUsed, SystemClock.elapsedRealtime() - paintAttemptStartedAt)) {
                            transientPaintRetryUsed = true;
                            schedulePaintVerification();
                        }
                        return;
                    }
                    // Both positive and negative samples must belong to
                    // the same measured geometry and the same WebView.
                    // A queued uniform sample from before a route/layout
                    // transition cannot authorize a renderer reload.
                    if (sampledLayout == null || latestUiLayout == null
                            || sampledWeb == null || getBridge() == null
                            || getBridge().getWebView() != sampledWeb
                            || !sampledLayout.toString().equals(latestUiLayout.toString())
                            || navigationPixels == null) {
                        retryPaintPrerequisites();
                        return;
                    }
                    final String sampleLayoutSignature = sampledLayout.toString();
                    if (RenderedSurfaceProbe.hasUiContrast(sample, galleryPixels)) {
                        // A nonuniform frame retires earlier uniform evidence.
                        uniformSampleGeneration = -1L;
                        uniformSampleLayout = null;
                        aospSettingsNegativeGeneration = -1L;
                        aospSettingsNegativeLayout = null;
                        aospSettingsNegativeUrl = null;
                        // Actual API29 cold screenshot showed only startup
                        // text, despite generic contrast and valid DOM geometry.
                        if (!RenderedSurfaceProbe.hasNavigationContrast(sample, navigationPixels)) {
                            Log.w("NovaGalleryBoot", "Startup contrast without confirmed gallery tabs");
                            redrawLegacyUnpaintedWindow(sampledWeb);
                            // Two samples in the same current window are
                            // necessary before checking the renderer itself.
                            // Geometry alone must not permanently suppress
                            // recovery of the reproduced stale placeholder.
                            if (BootRecoveryPolicy.sameNegativePaintEvidence(
                                    missingTabsGeneration, generation, missingTabsLayout, sampleLayoutSignature)) {
                                probeUnpaintedAcceptedLayout(sampledWeb, generation, sampleLayoutSignature);
                            } else {
                                missingTabsGeneration = generation;
                                missingTabsLayout = sampleLayoutSignature;
                                // A real negative tab sample needs its own bounded
                                // confirmation, even if insets/bounds already used
                                // the unrelated prerequisite retry.
                                if (BootRecoveryPolicy.canConfirmMissingTabs(missingTabsConfirmationUsed,
                                        currentLayoutValid, initialPaintVerified,
                                        activityResumed && hasWindowFocus(),
                                        SystemClock.elapsedRealtime() - paintAttemptStartedAt)) {
                                    missingTabsConfirmationUsed = true;
                                    schedulePaintVerification();
                                }
                            }
                            return;
                        }
                        missingTabsGeneration = -1L;
                        initialPaintVerified = true;
                        retireUnverifiedPaintRetry();
                        Log.i("NovaGalleryBoot", "First gallery compositor frame confirmed");
                        return;
                    }
                    redrawLegacyUnpaintedWindow(sampledWeb);
                    recoverAospSettingsRaster(sampledWeb, sampledUrl, generation, sampleLayoutSignature);
                    // A user may already have opened Safe, settings or a
                    // dark photo before the asynchronous PixelCopy returns.
                    // Apply the same untouched-local-startup restriction as
                    // missing-tab recovery to the uniform-frame path too.
                    if (!BootRecoveryPolicy.canActOnUniformStartupSample(
                            initialPaintVerified, startupUserInteracted,
                            galleryUiReady && currentLayoutValid,
                            activityResumed && hasWindowFocus(), sampledWeb.getUrl(),
                            SystemClock.elapsedRealtime() - paintAttemptStartedAt)) {
                        Log.i("NovaGalleryBoot", "Uniform sample outside untouched startup; ignored");
                        return;
                    }
                    // A single uniform frame can precede the real first
                    // compositor buffer on a working renderer. Do not reload
                    // or obscure a gallery on that isolated sample.
                    missingTabsGeneration = -1L;
                    missingTabsLayout = null;
                    if (!BootRecoveryPolicy.sameNegativePaintEvidence(
                            uniformSampleGeneration, generation, uniformSampleLayout, sampleLayoutSignature)) {
                        uniformSampleGeneration = generation;
                        uniformSampleLayout = sampleLayoutSignature;
                        if (BootRecoveryPolicy.canConfirmMissingTabs(uniformConfirmationUsed,
                                currentLayoutValid, initialPaintVerified,
                                activityResumed && hasWindowFocus(),
                                SystemClock.elapsedRealtime() - paintAttemptStartedAt)) {
                            uniformConfirmationUsed = true;
                            Log.w("NovaGalleryBoot", "Uniform startup sample; awaiting one confirmation");
                            schedulePaintVerification();
                        }
                        return;
                    }
                    Log.e("NovaGalleryBoot", "Confirmed uniform compositor despite React mount");
                    WebView web = sampledWeb;
                    if (isEmulatorRuntime() && !softwarePaintRetryAttempted
                            && !attemptedLocalBootRecovery && !automaticStartupRecreationUsed) {
                        softwarePaintRetryAttempted = true;
                        retireBootDocument();
                        // Switch rendering only after a verified blank frame,
                        // never for normally working gallery/video sessions.
                        // Arm native fallback before invoking the broken renderer.
                        // An exception must not leave both watchdogs cancelled.
                        mainHandler.postDelayed(nativeBootFallback, 18000L);
                        try {
                            web.setLayerType(View.LAYER_TYPE_SOFTWARE, null);
                            web.invalidate();
                            web.reload();
                            Log.w("NovaGalleryBoot", "One software-compositor retry");
                        } catch (RuntimeException unavailable) {
                            Log.w("NovaGalleryBoot", "Software-compositor retry unavailable");
                            mainHandler.removeCallbacks(nativeBootFallback);
                            mainHandler.postDelayed(nativeBootFallback, 2000L);
                        }
                    } else {
                        // The DOM can say ready while the compositor is still
                        // uniformly blank. A later geometry receipt is not
                        // proof of new pixels and must not hide native Retry.
                        showConfirmedUnpaintedFallback();
                    }
                } finally {
                    sample.recycle();
                }
            }, mainHandler);
        } catch (RuntimeException error) {
            paintCopyPending = false;
            sample.recycle();
            Log.w("NovaGalleryBoot", "Unable to sample Android window", error);
            // A synchronous surface/request error can occur before any
            // PixelCopy callback. Geometry may already have cancelled the
            // initial watchdog; retain its existing bounded paint recheck.
            retryPaintPrerequisites();
        }
    }

    /** An exhausted attempt with confirmed unpainted UI must not be
     * dismissed by a late geometry receipt. No extra automatic restart. */
    private void showConfirmedUnpaintedFallback() {
        confirmedBlankRecovery = true;
        galleryUiReady = false;
        currentLayoutValid = false;
        latestUiLayout = null;
        paintWindowGeneration++;
        cancelPaintVerification();
        mainHandler.removeCallbacks(localBootRecovery);
        mainHandler.removeCallbacks(nativeBootFallback);
        showNativeBootFallback();
    }

    /**
     * Two current samples with no contrast in the actual gallery tabs are
     * not proof of a frozen renderer. Ask for a constant JS reply; an
     * unanswered probe permits the existing one-shot Activity recovery,
     * or native Retry if it was already exhausted. Never interfere with a
     * touched or painted gallery, another route, or a retired window.
     */
    private void probeUnpaintedAcceptedLayout(WebView web, long paintGeneration, String sampledLayoutSignature) {
        if (web == null || unpaintedLayoutProbeUsed || startupProbePending
                || isFinishing() || isDestroyed() || manualRetryInProgress
                || startupRecreationInProgress || bootRecoveryView != null
                || !BootRecoveryPolicy.canProbeUnpaintedAcceptedLayout(
                        initialPaintVerified, startupUserInteracted, galleryUiReady && currentLayoutValid,
                        activityResumed && hasWindowFocus(), web.getUrl(),
                        SystemClock.elapsedRealtime() - paintAttemptStartedAt)) return;
        final long windowGeneration = layoutWindowGeneration;
        unpaintedLayoutProbeUsed = true;
        startupProbePending = true;
        final java.util.concurrent.atomic.AtomicBoolean finished =
                new java.util.concurrent.atomic.AtomicBoolean(false);
        final Runnable timeout = () -> {
            if (!finished.compareAndSet(false, true)) return;
            startupProbePending = false;
            if (isFinishing() || isDestroyed() || manualRetryInProgress || startupRecreationInProgress
                    || bootRecoveryView != null || paintGeneration != paintWindowGeneration
                    || windowGeneration != layoutWindowGeneration
                    || getBridge() == null || getBridge().getWebView() != web
                    || latestUiLayout == null || !sampledLayoutSignature.equals(latestUiLayout.toString())
                    || !BootRecoveryPolicy.canProbeUnpaintedAcceptedLayout(
                            initialPaintVerified, startupUserInteracted, galleryUiReady && currentLayoutValid,
                            activityResumed && hasWindowFocus(), web.getUrl(),
                            SystemClock.elapsedRealtime() - paintAttemptStartedAt)) return;
            // Real missing JS response AND repeated unpainted tabs. A stale
            // native receipt cannot cancel the one-shot recovery any longer.
            if (BootRecoveryPolicy.canRecoverUnpaintedAcceptedLayout(
                    attemptedLocalBootRecovery || automaticStartupRecreationUsed || softwarePaintRetryAttempted,
                    initialPaintVerified, startupUserInteracted, galleryUiReady && currentLayoutValid,
                    activityResumed && hasWindowFocus(), web.getUrl(),
                    SystemClock.elapsedRealtime() - paintAttemptStartedAt)) {
                retireBootDocument();
                replaceStalledStartupActivity();
            } else {
                Log.w("NovaGalleryBoot", "Startup still unpainted after bounded recovery; native Retry");
                showConfirmedUnpaintedFallback();
            }
        };
        mainHandler.postDelayed(timeout, 3500L);
        try {
            web.evaluateJavascript("1", ignored -> {
                if (finished.compareAndSet(false, true)) {
                    startupProbePending = false;
                    mainHandler.removeCallbacks(timeout);
                    // Any reply is liveness evidence. Do not recreate.
                }
            });
        } catch (RuntimeException unavailable) {
            if (finished.compareAndSet(false, true)) {
                startupProbePending = false;
                mainHandler.removeCallbacks(timeout);
            }
        }
    }

    @Override
    public boolean dispatchTouchEvent(android.view.MotionEvent event) {
        // A tap outside the explicit Retry control is genuine gallery use,
        // not permission to replace the Activity. Never steal that input.
        if (event.getActionMasked() == android.view.MotionEvent.ACTION_DOWN) {
            Rect bounds = new Rect();
            boolean retryTap = unverifiedPaintRetry != null
                    && unverifiedPaintRetry.getGlobalVisibleRect(bounds)
                    && bounds.contains((int) event.getRawX(), (int) event.getRawY());
            if (!retryTap) {
                startupUserInteracted = true;
                retireUnverifiedPaintRetry();
            }
        }
        return super.dispatchTouchEvent(event);
    }

    @Override
    public boolean dispatchKeyEvent(android.view.KeyEvent event) {
        if (event.getAction() == android.view.KeyEvent.ACTION_DOWN) {
            int key = event.getKeyCode();
            boolean retryActivation = unverifiedPaintRetry != null
                    && unverifiedPaintRetry.hasFocus()
                    && (key == android.view.KeyEvent.KEYCODE_ENTER
                        || key == android.view.KeyEvent.KEYCODE_DPAD_CENTER
                        || key == android.view.KeyEvent.KEYCODE_SPACE);
            if (!retryActivation) {
                startupUserInteracted = true;
                retireUnverifiedPaintRetry();
            }
        }
        return super.dispatchKeyEvent(event);
    }

    private boolean eligibleForUnverifiedPaintRetry(WebView web) {
        return web != null && !isFinishing() && !isDestroyed()
                && !manualRetryInProgress && !startupRecreationInProgress
                && bootRecoveryView == null && galleryUiReady
                && BootRecoveryPolicy.canOfferUnverifiedPaintRetry(
                        Build.VERSION.SDK_INT, everAcceptedGalleryLayout,
                        initialPaintVerified, startupUserInteracted,
                        activityResumed && hasWindowFocus(), web.getUrl(),
                        SystemClock.elapsedRealtime() - paintAttemptStartedAt);
    }

    private void retireUnverifiedPaintRetry() {
        mainHandler.removeCallbacks(unverifiedPaintDeadline);
        Button retry = unverifiedPaintRetry;
        unverifiedPaintRetry = null;
        if (retry != null && retry.getParent() instanceof ViewGroup) {
            ((ViewGroup) retry.getParent()).removeView(retry);
        }
    }

    private void scheduleUnverifiedPaintRetry() {
        WebView web = getBridge() == null ? null : getBridge().getWebView();
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O || initialPaintVerified
                || startupUserInteracted || !galleryUiReady || web == null
                || !BootRecoveryPolicy.isInitialGalleryUrl(web.getUrl())
                || bootRecoveryView != null || manualRetryInProgress || startupRecreationInProgress) {
            retireUnverifiedPaintRetry();
            return;
        }
        if (unverifiedPaintRetry != null) return;
        // Repeated layout reports never extend the original document deadline.
        mainHandler.removeCallbacks(unverifiedPaintDeadline);
        long remaining = Math.max(0L, 45_000L -
                (SystemClock.elapsedRealtime() - paintAttemptStartedAt));
        mainHandler.postDelayed(unverifiedPaintDeadline, remaining);
    }

    private void offerUnverifiedPaintRetry() {
        WebView web = getBridge() == null ? null : getBridge().getWebView();
        if (unverifiedPaintRetry != null || !eligibleForUnverifiedPaintRetry(web)) return;
        FrameLayout container = findViewById(android.R.id.content);
        if (container == null) return;
        Button retry = new Button(this);
        retry.setTag("nova-unverified-paint-retry");
        retry.setText("Retry opening gallery");
        retry.setAllCaps(false);
        retry.setMinHeight(dp(48));
        FrameLayout.LayoutParams placement = new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT,
                Gravity.TOP | Gravity.END);
        Insets safe = paintSystemInsets(getWindow().getDecorView());
        placement.topMargin = dp(8) + (safe == null ? 0 : safe.top);
        placement.rightMargin = dp(8) + (safe == null ? 0 : safe.right);
        placement.leftMargin = dp(8) + (safe == null ? 0 : safe.left);
        retry.setOnClickListener(view -> {
            // Revalidate the current document at the explicit user action.
            if (unverifiedPaintRetry != retry || getBridge() == null
                    || getBridge().getWebView() != web || !eligibleForUnverifiedPaintRetry(web)) {
                retireUnverifiedPaintRetry();
                return;
            }
            manualRetryInProgress = true;
            automaticStartupRecreationUsed = false;
            retry.setEnabled(false);
            mainHandler.removeCallbacks(localBootRecovery);
            mainHandler.removeCallbacks(nativeBootFallback);
            cancelPaintVerification();
            try { recreate(); }
            catch (RuntimeException unavailable) {
                manualRetryInProgress = false;
                retry.setEnabled(true);
                Log.w("NovaGalleryBoot", "Manual unverified-paint retry unavailable");
            }
        });
        unverifiedPaintRetry = retry;
        container.addView(retry, placement);
        Log.w("NovaGalleryBoot", "Startup paint unverified at deadline; optional native Retry");
    }

    private void schedulePaintVerification() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O &&
                BootRecoveryPolicy.canSchedulePaint(currentLayoutValid, initialPaintVerified,
                        paintVerificationScheduled, SystemClock.elapsedRealtime() - paintAttemptStartedAt)) {
            // Keep the earliest pending check. Repeated valid/invalid layout
            // transitions in the same window must not postpone it indefinitely.
            paintVerificationScheduled = mainHandler.postDelayed(verifyPaint, 2500L);
        }
    }

    private int dp(int value) {
        return Math.round(value * getResources().getDisplayMetrics().density);
    }

    /**
     * If even inline startup JavaScript/WebView paint cannot execute, render
     * an Android-native recovery screen with an accessible Retry action.
     * Never reload indefinitely, delete application data or require network.
     */
    private void showNativeBootFallback() {
        if (isFinishing() || isDestroyed() || galleryUiReady || bootRecoveryView != null) return;
        retireUnverifiedPaintRetry();
        if (!activityResumed || !hasWindowFocus()) {
            bootFallbackAwaitingFocus = true;
            return;
        }
        bootFallbackAwaitingFocus = false;
        // If a requested replacement never destroyed this Activity, the
        // existing native Retry must still work; don't reject later valid
        // geometry forever solely because recreate() was requested.
        startupRecreationInProgress = false;
        FrameLayout container = findViewById(android.R.id.content);
        if (container == null) return;
        WebView stalledWeb = getBridge() == null ? null : getBridge().getWebView();
        // Privacy and other local routes can be active before the initial
        // home layout receipt. A late home watchdog must not cover them.
        if (stalledWeb != null && BootRecoveryPolicy.isLocalNonHomeDocument(stalledWeb.getUrl())) {
            Log.i("NovaGalleryBoot", "Home startup fallback retired on another local route");
            return;
        }
        probeMissingGallery(stalledWeb, "native-fallback");
        FrameLayout overlay = new FrameLayout(this);
        overlay.setTag("nova-native-boot-recovery");
        // The full-screen recovery owns input, even outside its button.
        // Do not let a tap or accessibility action reach a hidden gallery.
        overlay.setClickable(true);
        overlay.setFocusable(true);
        overlay.setBackgroundColor(Color.rgb(15, 17, 23));
        LinearLayout body = new LinearLayout(this);
        body.setGravity(Gravity.CENTER);
        body.setOrientation(LinearLayout.VERTICAL);
        body.setPadding(dp(24), dp(24), dp(24), dp(24));
        TextView title = new TextView(this);
        title.setText("Nova Gallery");
        title.setTextSize(24f);
        title.setGravity(Gravity.CENTER);
        title.setTextColor(Color.WHITE);
        TextView desc = new TextView(this);
        desc.setText("The gallery could not finish displaying. Your photos and Safe are unchanged.");
        desc.setTextSize(16f);
        desc.setGravity(Gravity.CENTER);
        desc.setTextColor(Color.rgb(208, 212, 220));
        desc.setPadding(0, dp(16), 0, dp(20));
        Button retry = new Button(this);
        retry.setText("Retry opening gallery");
        retry.setAllCaps(false);
        retry.setMinHeight(dp(48));
        retry.setOnClickListener(v -> {
            if (isFinishing() || isDestroyed() || manualRetryInProgress) return;
            manualRetryInProgress = true;
            // An explicit user retry can begin a new bounded startup attempt.
            automaticStartupRecreationUsed = false;
            // The automatic recovery failed. Rebuild the Activity/bridge
            // only on an explicit retry; never delete data or loop automatically.
            v.setEnabled(false);
            mainHandler.removeCallbacks(localBootRecovery);
            mainHandler.removeCallbacks(nativeBootFallback);
            cancelPaintVerification();
            try { recreate(); }
            catch (RuntimeException unavailable) {
                // Keep the only usable recovery control available if Android
                // rejects the explicit recreation request.
                manualRetryInProgress = false;
                v.setEnabled(true);
                Log.w("NovaGalleryBoot", "Manual startup retry unavailable");
            }
        });
        body.addView(title);
        body.addView(desc);
        body.addView(retry);
        overlay.addView(body, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        ViewCompat.setOnApplyWindowInsetsListener(overlay, (view, insets) -> {
            Insets safe = insets.getInsets(WindowInsetsCompat.Type.statusBars()
                    | WindowInsetsCompat.Type.navigationBars()
                    | WindowInsetsCompat.Type.displayCutout()
                    | WindowInsetsCompat.Type.captionBar());
            view.setPadding(safe.left, safe.top, safe.right, safe.bottom);
            return insets;
        });
        container.addView(overlay, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        bootRecoveryView = overlay;
        if (stalledWeb != null) {
            // Confirmed blank recovery is terminal for this Activity.
            // Remove the failed WebView from composition as well as input
            // and accessibility; a stuck surface must not obscure Retry.
            // A timeout-only overlay still allows late gallery recovery.
            if (confirmedBlankRecovery) stalledWeb.setVisibility(View.INVISIBLE);
            recoveryWebView = stalledWeb;
            recoveryWebAccessibility = stalledWeb.getImportantForAccessibility();
            stalledWeb.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS);
            stalledWeb.clearFocus();
        }
        retry.requestFocus();
        ViewCompat.requestApplyInsets(overlay);
        Log.e("NovaGalleryBoot", "Local WebView never rendered; showing native recovery UI");
    }

    /** Called by the SystemInsets plugin after the React gallery shell mounts. */
    public void onGalleryUiReady(JSObject metrics) {
        onGalleryUiReady(metrics, () -> {}, ignored -> {});
    }

    private static double layoutNumber(JSObject metrics, String name) {
        Object value = metrics.opt(name);
        return value instanceof Number ? ((Number) value).doubleValue() : Double.NaN;
    }

    private static boolean validGalleryMetrics(JSObject metrics) {
        if (metrics == null || !"OK".equals(metrics.optString("layoutIssue", ""))) return false;
        String[] names = {"viewportWidth", "viewportHeight", "navBottom", "navWidth", "navHeight",
                "navInnerBottom", "navInnerLeft", "navInnerRight", "minLinkWidth", "minLinkHeight",
                "maxLinkBottom", "minLinkLeft", "maxLinkRight"};
        double[] values = new double[14];
        for (int i = 0; i < names.length; i++) values[i] = layoutNumber(metrics, names[i]);
        double contentTop = layoutNumber(metrics, "contentTop"), safeTop = layoutNumber(metrics, "safeTop");
        if (Double.isNaN(contentTop) || Double.isInfinite(contentTop)
                || Double.isNaN(safeTop) || Double.isInfinite(safeTop)) return false;
        values[13] = contentTop - safeTop;
        return BootRecoveryPolicy.validGalleryGeometry(values, layoutNumber(metrics, "links"),
                Boolean.TRUE.equals(metrics.opt("nativeInsetsReady")),
                !Boolean.FALSE.equals(metrics.opt("imeOpen")));
    }

    void onGalleryUiReady(JSObject metrics, Runnable processed,
                          java.util.function.Consumer<String> unavailable) {
        final long receivedGeneration = layoutWindowGeneration;
        if (!mainHandler.post(() -> {
            if (isFinishing() || isDestroyed()) {
                unavailable.accept("LAYOUT_WINDOW_INACTIVE");
                return;
            }
            // A queued report from before a completed focus transition
            // needs a new inset measurement, not repeated old geometry.
            String receiptRejection = BootRecoveryPolicy.layoutReceiptRejection(
                    receivedGeneration, layoutWindowGeneration, activityResumed, hasWindowFocus());
            if (receiptRejection != null) {
                unavailable.accept(receiptRejection);
                return;
            }
            // Once actual blank pixels required terminal recovery, only
            // the explicit native Retry recreates the Activity. Geometry
            // alone cannot dismiss the surface or authorize optional work.
            if (!BootRecoveryPolicy.canAcceptLayoutDuringRecovery(
                    confirmedBlankRecovery, manualRetryInProgress || startupRecreationInProgress)) {
                unavailable.accept("LAYOUT_RECOVERY_ACTIVE");
                return;
            }
            String claimedIssue = metrics == null
                    ? "MISSING_METRICS" : metrics.optString("layoutIssue", "NO_LAYOUT_VERDICT");
            // A report can be delivered after Android has changed its window
            // even if it was queued in JS before that transition. Require
            // the native generation of the actual measured insets for OK.
            double measuredWindow = metrics == null ? Double.NaN
                    : layoutNumber(metrics, "nativeWindowGeneration");
            if (metrics != null && (metrics.has("nativeWindowGeneration") || "OK".equals(claimedIssue))
                    && !BootRecoveryPolicy.isMeasuredWindowCurrent(measuredWindow, layoutWindowGeneration)) {
                unavailable.accept("LAYOUT_WINDOW_STALE");
                return;
            }
            boolean valid = validGalleryMetrics(metrics);
            String issue = "OK".equals(claimedIssue) && !valid
                    ? "NATIVE_GEOMETRY_REJECTED" : claimedIssue;
            // Do not expose a rejected claimed OK to native consumers.
            latestUiLayout = "NATIVE_GEOMETRY_REJECTED".equals(issue) ? null : metrics;
            if (!issue.equals(lastLayoutIssue)) {
                Log.i("NovaGalleryBoot", "React navigation evidence: " + issue);
                lastLayoutIssue = issue;
            }
            // A React effect or a native plugin callback is NOT proof that
            // a safe, visible, tappable gallery was painted. In particular,
            // incomplete/zero-sized navigation must not cancel the watchdog.
            boolean wasCurrent = currentLayoutValid;
            currentLayoutValid = valid;
            if (!valid) {
                // A previous sample is no longer evidence for this window.
                // Never turn an obsolete uniform image into a reload.
                paintWindowGeneration++;
                // Negative evidence is useful and may be acknowledged;
                // an invalid claimed OK must never become JS readiness.
                if ("OK".equals(claimedIssue)) unavailable.accept("LAYOUT_GEOMETRY_INVALID");
                else processed.run();
                return;
            }
            boolean firstMount = !galleryUiReady;
            galleryUiReady = true;
            everAcceptedGalleryLayout = true;
            if (firstMount) Log.i("NovaGalleryBoot", "React gallery UI mounted");
            mainHandler.removeCallbacks(localBootRecovery);
            mainHandler.removeCallbacks(nativeBootFallback);
            bootRecoveryAwaitingFocus = false;
            bootFallbackAwaitingFocus = false;
            if ((firstMount || !wasCurrent) && !initialPaintVerified) schedulePaintVerification();
            if (bootRecoveryView != null) {
                ViewGroup parent = (ViewGroup) bootRecoveryView.getParent();
                if (parent != null) parent.removeView(bootRecoveryView);
                bootRecoveryView = null;
                // A timeout-only overlay may be removed on a late valid
                // receipt; restore the original accessibility policy.
                if (recoveryWebView != null) {
                    recoveryWebView.setImportantForAccessibility(recoveryWebAccessibility);
                    recoveryWebView = null;
                }
            }
            scheduleUnverifiedPaintRetry();
            processed.run();
        })) unavailable.accept("LAYOUT_WINDOW_INACTIVE");
    }

    /**
     * CI-only DOM readiness probe for an unpainted gallery. Return a fixed,
     * privacy-safe set of booleans/dimensions: never a URL/hash, HTML, folder
     * name, PIN, photo or exception message. A missing evaluateJavascript
     * callback distinguishes a stalled renderer from a mounted-but-hidden UI.
     * This never changes app state or reload timing.
     */
    private void probeMissingGallery(WebView web, String stage) {
        if (!isEmulatorRuntime() || web == null) return;
        Log.w("NovaGalleryBoot", "DOM probe requested stage=" + stage
                + " web=" + web.getWidth() + "x" + web.getHeight()
                + " shown=" + web.isShown() + " focus=" + hasWindowFocus());
        final String probe = "(function(){try{var d=document,r=d.documentElement;"
                + "var has=function(s){return !!d.querySelector(s)};"
                + "return 'ready='+d.readyState"
                + "+',root='+has('#root')"
                + "+',shell='+has('[data-app-shell]')"
                + "+',route='+has('[data-nova-route-content]')"
                + "+',tabs='+has('[data-bottom-nav]')"
                + "+',pending='+has('[data-nova-route-pending]')"
                + "+',recovery='+has('[data-nova-react-recovery]')"
                + "+',bootPhase='+String(r.dataset.novaBootPhase||'unset')"
                + "+',rootChildren='+(d.getElementById('root')?d.getElementById('root').childElementCount:-1)"
                + "+',insets='+String(r.dataset.novaInsetsReady==='true')"
                + "+',size='+innerWidth+'x'+innerHeight;"
                + "}catch(e){return 'probe-error'}})()";
        // Missing callbacks distinguish a stalled renderer from a returned
        // false. Emulator-only diagnostic; no media metadata is collected.
        final java.util.concurrent.atomic.AtomicBoolean completed =
                new java.util.concurrent.atomic.AtomicBoolean(false);
        final Runnable timeout = () -> {
            if (completed.compareAndSet(false, true)) {
                Log.w("NovaGalleryBoot", "DOM probe stage=" + stage
                        + " result=CALLBACK_TIMEOUT");
            }
        };
        mainHandler.postDelayed(timeout, 3500L);
        try {
            web.evaluateJavascript(probe, value -> {
                if (completed.compareAndSet(false, true)) {
                    mainHandler.removeCallbacks(timeout);
                    Log.w("NovaGalleryBoot", "DOM probe stage=" + stage + " result=" + value);
                }
            });
        } catch (RuntimeException ignored) {
            completed.set(true);
            mainHandler.removeCallbacks(timeout);
            Log.w("NovaGalleryBoot", "DOM probe unavailable stage=" + stage);
        }
    }

    // On some API 29/33 WebView provider images, local Capacitor assets can
    // stall at 10% before a single JS callback runs. Recover a stalled LOCAL
    // page once per Activity, never restart an already loaded gallery, and
    // never create a reload loop for a slow network URL.
    private void recoverStalledLocalBoot() {
        if (isFinishing() || isDestroyed() || attemptedLocalBootRecovery || galleryUiReady
                || startupProbePending || startupRecreationInProgress || manualRetryInProgress) return;
        // Permission dialogs, the lock screen and task backgrounding must not
        // trigger a reload of a suspended renderer.
        if (!activityResumed || !hasWindowFocus()) {
            bootRecoveryAwaitingFocus = true;
            return;
        }
        bootRecoveryAwaitingFocus = false;
        if (getBridge() == null) {
            mainHandler.postDelayed(nativeBootFallback, 12000L);
            return;
        }
        WebView web = getBridge().getWebView();
        if (web == null) {
            attemptedLocalBootRecovery = true;
            mainHandler.postDelayed(nativeBootFallback, 2000L);
            return;
        }
        String url = web.getUrl();
        if (BootRecoveryPolicy.isLocalNonHomeDocument(url)) return;
        if (!BootRecoveryPolicy.isInitialGalleryUrl(url)) {
            // Never reload an external URL or an uninitialized WebView. Still
            // provide user-controlled recovery for a failed local bootstrap.
            attemptedLocalBootRecovery = true;
            mainHandler.postDelayed(nativeBootFallback, 2000L);
            return;
        }
        // A reload of the same WebView cannot be relied on when its JS
        // engine no longer answers. At the existing watchdog deadline, probe
        // liveness with a constant expression (no user data or URL logging).
        // Only a never-interactive initial gallery may replace its Activity.
        if (BootRecoveryPolicy.canAutomaticallyRecoverInitialDocument(
                automaticStartupRecreationUsed, everAcceptedGalleryLayout,
                initialPaintVerified, startupUserInteracted, true, url)) {
            final long generation = layoutWindowGeneration;
            startupProbePending = true;
            final java.util.concurrent.atomic.AtomicBoolean finished =
                    new java.util.concurrent.atomic.AtomicBoolean(false);
            final Runnable timeout = () -> {
                if (finished.compareAndSet(false, true))
                    finishStartupProbe(web, generation, true);
            };
            mainHandler.postDelayed(timeout, 3500L);
            try {
                web.evaluateJavascript("1", value -> {
                    if (finished.compareAndSet(false, true)) {
                        mainHandler.removeCallbacks(timeout);
                        // Any delivered callback is liveness evidence,
                        // even an unexpected/null result. Only a genuine
                        // timeout permits automatic Activity replacement.
                        finishStartupProbe(web, generation, false);
                    }
                });
            } catch (RuntimeException unavailable) {
                // An exception is not proof that the renderer is unresponsive.
                if (finished.compareAndSet(false, true)) {
                    mainHandler.removeCallbacks(timeout);
                    finishStartupProbe(web, generation, false);
                }
            }
            return;
        }
        // The home document may still be visible, but automatic recovery
        // is no longer authorized. Leave the existing user-controlled Retry.
        attemptedLocalBootRecovery = true;
        mainHandler.postDelayed(nativeBootFallback, 2000L);
    }

    private void finishStartupProbe(WebView web, long generation, boolean unanswered) {
        startupProbePending = false;
        if (isFinishing() || isDestroyed() || galleryUiReady || attemptedLocalBootRecovery
                || manualRetryInProgress || startupRecreationInProgress) return;
        if (!activityResumed || !hasWindowFocus()) {
            bootRecoveryAwaitingFocus = true;
            return;
        }
        if (generation != layoutWindowGeneration) {
            mainHandler.removeCallbacks(localBootRecovery);
            mainHandler.postDelayed(localBootRecovery, 1500L);
            return;
        }
        if (getBridge() == null || getBridge().getWebView() != web) {
            attemptedLocalBootRecovery = true;
            mainHandler.postDelayed(nativeBootFallback, 2000L);
            return;
        }
        String url = web.getUrl();
        if (BootRecoveryPolicy.isLocalNonHomeDocument(url)) return;
        if (!BootRecoveryPolicy.canAutomaticallyRecoverInitialDocument(
                automaticStartupRecreationUsed, everAcceptedGalleryLayout,
                initialPaintVerified, startupUserInteracted, true, url)) {
            attemptedLocalBootRecovery = true;
            mainHandler.postDelayed(nativeBootFallback, 2000L);
            return;
        }
        if (unanswered) {
            replaceStalledStartupActivity();
            return;
        }
        reloadStalledLocalDocument(web);
    }

    /** One shared allowance for both initial-stall paths. */
    private void replaceStalledStartupActivity() {
        // Replace the Activity/bridge instead of replaying the same
        // stalled document. Preserve the one-shot receipt across the
        // saved state; the replacement never automatically reloads again.
        automaticStartupRecreationUsed = true;
        startupRecreationInProgress = true;
        attemptedLocalBootRecovery = true;
        Log.w("NovaGalleryBoot", "Unanswered startup JS probe: one fresh Activity recovery");
        // Android may accept recreate() without immediately destroying
        // the old window. Keep a bounded fallback on the old Activity;
        // onDestroy cancels it if replacement actually proceeds.
        mainHandler.postDelayed(nativeBootFallback, 20000L);
        try { recreate(); }
        catch (RuntimeException unavailable) {
            startupRecreationInProgress = false;
            mainHandler.removeCallbacks(nativeBootFallback);
            mainHandler.postDelayed(nativeBootFallback, 2000L);
        }
    }

    private void reloadStalledLocalDocument(WebView web) {
        int progress = web.getProgress();
        attemptedLocalBootRecovery = true;
        // The URL can include a private Safe folder identifier in its hash.
        // Log only generic progress and non-personal diagnostic evidence.
        Log.w("NovaGalleryBoot", "One-time blank gallery recovery: progress=" + progress);
        // Evaluate the existing policy before retiring its measured evidence.
        final boolean switchSoftware = BootRecoveryPolicy.trySoftwareFallback(
                progress, latestUiLayout != null
                        && "OK".equals(latestUiLayout.optString("layoutIssue", ""))
                        && latestUiLayout.optBoolean("nativeInsetsReady", false),
                softwarePaintRetryAttempted, isEmulatorRuntime());
        retireBootDocument();
        // Arm recovery before diagnostics or any renderer operation, including
        // setLayerType. An exception in an optional emulator workaround must
        // not crash the Activity or consume the only normal reload.
        mainHandler.postDelayed(nativeBootFallback, 20000L);
        try {
            probeMissingGallery(web, "before-reload");
        } catch (RuntimeException unavailable) {
            Log.w("NovaGalleryBoot", "Startup diagnostic unavailable");
        }
        if (switchSoftware) {
            softwarePaintRetryAttempted = true;
            try {
                web.setLayerType(View.LAYER_TYPE_SOFTWARE, null);
                Log.w("NovaGalleryBoot", "Startup software compositor fallback (no React geometry)");
            } catch (RuntimeException unavailable) {
                Log.w("NovaGalleryBoot", "Startup software compositor unavailable; retaining normal reload");
            }
        }
        try {
            web.stopLoading();
            web.reload();
        } catch (RuntimeException unavailable) {
            Log.w("NovaGalleryBoot", "Local startup reload unavailable");
            mainHandler.removeCallbacks(nativeBootFallback);
            mainHandler.postDelayed(nativeBootFallback, 2000L);
        }
    }

    private static boolean isEmulatorRuntime() {
        String hardware = Build.HARDWARE == null ? "" : Build.HARDWARE.toLowerCase(java.util.Locale.ROOT);
        String fingerprint = Build.FINGERPRINT == null ? "" : Build.FINGERPRINT.toLowerCase(java.util.Locale.ROOT);
        String model = Build.MODEL == null ? "" : Build.MODEL.toLowerCase(java.util.Locale.ROOT);
        return hardware.contains("ranchu") || hardware.contains("goldfish")
                || fingerprint.startsWith("generic") || model.contains("emulator");
    }

    /**
     * Android 10/13 CI shows a fully focused, correctly-sized WebView yet
     * evaluateJavascript callbacks NEVER return. Diagnose whether Chromium's
     * isolated renderer is unresponsive, instead of attributing it to GPU
     * composition without evidence. Diagnostic only; never kill a renderer,
     * reload a user's screen, or log a URL/photo/private directory.
     *
     * Android API 29 introduced WebViewRenderProcessClient. Matrix361
     * reproduced the same stall on API31 as well as 29/30/33. Observe only
     * affected disposable emulator images, not personal devices.
     */
    private void installEmulatorRendererHealthObserver(WebView web) {
        if (web == null || !isEmulatorRuntime()
                || !BootRecoveryPolicy.observeLegacyRendererOnEmulator(
                        Build.VERSION.SDK_INT, true)) return;
        web.setWebViewRenderProcessClient(getMainExecutor(),
                new WebViewRenderProcessClient() {
                    @Override
                    public void onRenderProcessUnresponsive(
                            WebView view, WebViewRenderProcess renderer) {
                        Log.e("NovaGalleryBoot", "Chromium renderer UNRESPONSIVE"
                                + " web=" + view.getWidth() + "x" + view.getHeight()
                                + " focused=" + hasWindowFocus());
                    }

                    @Override
                    public void onRenderProcessResponsive(
                            WebView view, WebViewRenderProcess renderer) {
                        Log.i("NovaGalleryBoot", "Chromium renderer RESPONSIVE");
                    }
                });
    }

    @Override
    public void onCreate(Bundle savedInstanceState) {
        // Capacitor 4+ (including 8): ALL local plugins MUST be registered
        // BEFORE BridgeActivity.onCreate constructs its native JS bridge.
        // Otherwise SystemInsets, MediaStore/Safe and NativeAds are unavailable
        // even though Android Java compilation passes.
        registerPlugin(SecureVaultPlugin.class);
        registerPlugin(NativeAdsPlugin.class);
        registerPlugin(SystemInsetsPlugin.class);
        if (savedInstanceState != null && savedInstanceState.getBoolean(STARTUP_RECREATED, false)) {
            automaticStartupRecreationUsed = true;
            attemptedLocalBootRecovery = true;
            softwarePaintRetryAttempted = true;
        }
        super.onCreate(savedInstanceState);

        if (Build.VERSION.SDK_INT == 29 && isEmulatorRuntime()) {
            try {
                android.content.pm.PackageInfo provider = WebView.getCurrentWebViewPackage();
                if (provider != null) {
                    startupWebViewProvider = provider.packageName;
                    startupWebViewVersion = provider.versionName;
                }
            } catch (RuntimeException unavailable) {
                Log.w("NovaGalleryBoot", "Optional WebView provider identification unavailable");
            }
        }

        if (getBridge() != null && getBridge().getWebView() != null) {
            // Renderer health observation is diagnostic only. An older
            // provider rejecting this optional API must not abort onCreate
            // before the actual startup watchdog can be registered.
            try { installEmulatorRendererHealthObserver(getBridge().getWebView()); }
            catch (RuntimeException unavailable) {
                Log.w("NovaGalleryBoot", "Emulator renderer health observer unavailable");
            }
        }
        if (BootRecoveryPolicy.observeLegacyRendererOnEmulator(
                Build.VERSION.SDK_INT, isEmulatorRuntime())) {
            // Controlled A/B: default first-frame compositor vs failed
            // early-software builds. One-time fallback is preserved.
            Log.i("NovaGalleryBoot", "Legacy emulator uses default first-frame WebView compositor");
        }
        applyTransparentStatusBar();
        // A stuck blank WebView needs one bounded recovery even at 100% load
        // progress. React's native UI-ready handshake cancels this watchdog.
        if (automaticStartupRecreationUsed) mainHandler.postDelayed(nativeBootFallback, 20_000L);
        else mainHandler.postDelayed(localBootRecovery, 25_000L);

        // Media permission is requested by the web layer (SecureVault.requestMediaPermission)
        // right before the first scan, so scanning can never race the dialog.
    }

    @Override
    public void onSaveInstanceState(Bundle state) {
        super.onSaveInstanceState(state);
        state.putBoolean(STARTUP_RECREATED, automaticStartupRecreationUsed);
    }

    // ── Прозрачный статус-бар ──────────────────────────────────────────────
    private void applyTransparentStatusBar() {
        Window w = getWindow();
        // Consistent edge-to-edge coordinates on Android 7 through 17.
        // Java WindowInsetsCompat supplies padding for every actual system bar.
        WindowCompat.setDecorFitsSystemWindows(w, false);
        w.clearFlags(WindowManager.LayoutParams.FLAG_TRANSLUCENT_STATUS);
        w.addFlags(WindowManager.LayoutParams.FLAG_DRAWS_SYSTEM_BAR_BACKGROUNDS);
        w.setStatusBarColor(Color.TRANSPARENT);
        w.setNavigationBarColor(Color.TRANSPARENT);
    }

    // ── Жизненный цикл ────────────────────────────────────────────────────
    @Override
    protected void onActivityResult(int requestCode, int resultCode, @Nullable Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == SecureVaultPlugin.DELETE_REQUEST_CODE) {
            SecureVaultPlugin.onDeleteRequestResult(this, resultCode);
        }
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode == SecureVaultPlugin.MEDIA_PERM_REQUEST_CODE) {
            SecureVaultPlugin.onMediaPermissionResult(this, permissions, grantResults);
        }
    }

    // OEMs can change 3-button/gesture mode without dispatching an insets event
    // until the next activity resume or rotation. Request an insets pass.
    private void refreshSystemAreas() {
        getWindow().getDecorView().post(() -> {
            if (isFinishing() || isDestroyed()) return;
            WebView web = getBridge() == null ? null : getBridge().getWebView();
            if (web != null) {
                // Both insets and renderer layout can become stale after
                // wm-size, density, split-screen, rotation or task resume.
                // Ask for a NEW layout/paint without reloading the page.
                // Reloading would discard Safe/gallery navigation state.
                ViewCompat.requestApplyInsets(web);
                web.requestLayout();
                web.postInvalidate();
            } else {
                ViewCompat.requestApplyInsets(getWindow().getDecorView());
            }
        });
    }

    @Override
    public void onResume() {
        super.onResume();
        activityResumed = true;
        retireWindowGeneration();
        refreshSystemAreas();
        // Focus can return before onResume. Preserve the existing bounded
        // retry when the paused Activity had deferred it, without reloading
        // a backgrounded window or starting a second recovery chain.
        if (hasWindowFocus() && !galleryUiReady) {
            if (bootFallbackAwaitingFocus) {
                bootFallbackAwaitingFocus = false;
                mainHandler.removeCallbacks(nativeBootFallback);
                mainHandler.postDelayed(nativeBootFallback, 1500L);
            } else if (bootRecoveryAwaitingFocus) {
                bootRecoveryAwaitingFocus = false;
                mainHandler.removeCallbacks(localBootRecovery);
                mainHandler.postDelayed(localBootRecovery, 1500L);
            }
        }
        if (galleryUiReady && !initialPaintVerified) schedulePaintVerification();
    }

    @Override
    public void onPause() {
        activityResumed = false;
        retireUnverifiedPaintRetry();
        retireWindowGeneration();
        currentLayoutValid = false;
        latestUiLayout = null;
        cancelPaintVerification();
        super.onPause();
    }

    @Override
    public void onConfigurationChanged(Configuration configuration) {
        super.onConfigurationChanged(configuration);
        retireUnverifiedPaintRetry();
        retireWindowGeneration();
        currentLayoutValid = false;
        latestUiLayout = null;
        cancelPaintVerification();
        refreshSystemAreas();
        if (galleryUiReady && !initialPaintVerified) schedulePaintVerification();
    }

    @Override
    public void onMultiWindowModeChanged(boolean inMultiWindowMode,
                                         Configuration newConfig) {
        super.onMultiWindowModeChanged(inMultiWindowMode, newConfig);
        retireUnverifiedPaintRetry();
        retireWindowGeneration();
        currentLayoutValid = false;
        latestUiLayout = null;
        cancelPaintVerification();
        // Some OEM split-screen transitions do not dispatch the usual
        // orientation callback. Never keep stale side/caption-bar insets.
        refreshSystemAreas();
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        // Android may repeat the same focus notification. It does not
        // establish a new native window; do not discard its live receipt.
        // onPause/onResume/configuration still independently retire it.
        if (lastReportedWindowFocus != null && lastReportedWindowFocus == hasFocus) return;
        lastReportedWindowFocus = hasFocus;
        retireUnverifiedPaintRetry();
        retireWindowGeneration();
        // Focus can change without a pause or resize (e.g. system dialogs).
        // The old accepted geometry cannot authorize a fresh paint sample.
        currentLayoutValid = false;
        latestUiLayout = null;
        cancelPaintVerification();
        if (hasFocus && activityResumed && !isFinishing() && !isDestroyed()) {
            // Gesture/3-button mode can change while we are backgrounded.
            refreshSystemAreas();
            if (!galleryUiReady) {
                if (bootFallbackAwaitingFocus) {
                    bootFallbackAwaitingFocus = false;
                    mainHandler.removeCallbacks(nativeBootFallback);
                    mainHandler.postDelayed(nativeBootFallback, 1500L);
                } else if (bootRecoveryAwaitingFocus) {
                    bootRecoveryAwaitingFocus = false;
                    mainHandler.removeCallbacks(localBootRecovery);
                    mainHandler.postDelayed(localBootRecovery, 1500L);
                }
            }
            // A new current-window layout receipt re-arms the bounded
            // paint check. Never sample using geometry from before focus loss.
        }
    }

    @Override
    public void onDestroy() {
        activityResumed = false;
        retireUnverifiedPaintRetry();
        retireWindowGeneration();
        cancelPaintVerification();
        mainHandler.removeCallbacksAndMessages(null);
        latestUiLayout = null;
        lastLayoutIssue = "";
        bootRecoveryView = null;
        super.onDestroy();
    }
}
