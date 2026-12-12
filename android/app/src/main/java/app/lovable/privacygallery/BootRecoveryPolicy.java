package app.lovable.privacygallery;

/**
 * Startup recovery is intentionally narrow. It never runs for an interactive
 * gallery or photo viewer, only after the native watchdog observed a stalled
 * local URL with no validated UI, and the app remains in the foreground.
 */
public final class BootRecoveryPolicy {
    private BootRecoveryPolicy() {}

    /** Observe the reproduced failing API29/30/31/33 emulator renderers.
     * No renderer, recovery timing or real-device behavior is changed. */
    public static boolean observeLegacyRendererOnEmulator(int sdk, boolean emulator) {
        return emulator && (sdk == 29 || sdk == 30 || sdk == 31 || sdk == 33);
    }

    /** A fresh Activity is permitted only for an initial local gallery
     * whose JS liveness probe timed out. No private/deep-link routes,
     * previous valid geometry, verified pixels, background or repeat. */
    public static boolean canReplaceUnresponsiveStartup(boolean alreadyRecreated,
            boolean everAcceptedLayout, boolean paintVerified, boolean foreground, String url) {
        if (alreadyRecreated || everAcceptedLayout || paintVerified || !foreground || url == null)
            return false;
        return isInitialGalleryUrl(url);
    }

    public static boolean isInitialGalleryUrl(String url) {
        return "https://localhost/".equals(url) || "https://localhost/#/".equals(url)
                || "http://localhost/".equals(url) || "http://localhost/#/".equals(url);
    }

    /** No-layout startup recovery belongs to the local home document only.
     * A missing native receipt is not proof that another route is broken. */
    public static boolean isLocalNonHomeDocument(String url) {
        return url != null && (url.startsWith("https://localhost/") ||
                url.startsWith("http://localhost/")) && !isInitialGalleryUrl(url);
    }

    /** Even an unanswered startup probe cannot take away a document that
     * the owner has interacted with while the probe was outstanding. */
    public static boolean canAutomaticallyRecoverInitialDocument(boolean alreadyAttempted,
            boolean everAcceptedLayout, boolean paintVerified, boolean interacted,
            boolean foreground, String url) {
        return !interacted && canReplaceUnresponsiveStartup(alreadyAttempted,
                everAcceptedLayout, paintVerified, foreground, url);
    }

    /** Previously accepted DOM geometry is not proof of interactive UI.
     * This branch is considered only after two current samples lack tab
     * contrast and a JS liveness probe is unanswered. No new allowance. */
    public static boolean canRecoverUnpaintedAcceptedLayout(boolean alreadyAttempted,
            boolean paintVerified, boolean interacted, boolean currentLayout,
            boolean foreground, String url, long ageMs) {
        return !alreadyAttempted && canProbeUnpaintedAcceptedLayout(
                paintVerified, interacted, currentLayout, foreground, url, ageMs);
    }

    /** The last failed automatic attempt still needs an independent native
     * Retry surface. Permit the same bounded liveness probe after exhaustion,
     * but never grant another automatic reload or Activity replacement. */
    public static boolean canProbeUnpaintedAcceptedLayout(boolean paintVerified,
            boolean interacted, boolean currentLayout, boolean foreground, String url, long ageMs) {
        return !interacted && currentLayout && ageMs >= 0 && ageMs <= 45_000L
                && canReplaceUnresponsiveStartup(false, false, paintVerified, foreground, url);
    }

    /** Uniform pixels must not take away an interactive or non-home
     * route. The caller additionally verifies sampled geometry and WebView
     * identity; this is not a new recovery budget. */
    public static boolean canActOnUniformStartupSample(boolean paintVerified,
            boolean interacted, boolean currentLayout, boolean foreground, String url, long ageMs) {
        return canProbeUnpaintedAcceptedLayout(paintVerified, interacted, currentLayout,
                foreground, url, ageMs);
    }

    /** Matrix395 recorded raster/font-buffer errors on API29. A measured
     * unpainted startup/settings frame may ask the existing WebView to
     * redraw in place once. Never reload, switch GPU, obscure a route or
     * act on private/media screens. No readiness is inferred from this. */
    public static boolean canRedrawLegacyUnpaintedWindow(int sdk, boolean emulator,
            boolean attempted, boolean valid, boolean verified, boolean foreground,
            String url, long ageMs) {
        boolean localSettings = "https://localhost/#/settings".equals(url)
                || "http://localhost/#/settings".equals(url);
        return emulator && (sdk == 29 || sdk == 30) && foreground
                && (isInitialGalleryUrl(url) || localSettings)
                && canSchedulePaint(valid, verified, attempted, ageMs);
    }

    /** Matrix397/398: only the Android 10 AOSP emulator's Chromium 74
     * raster path is still failing. Do not change any real phone, Google
     * provider, Android 11, or a private/media route. */
    public static boolean affectedAospSettingsRaster(int sdk, boolean emulator,
            String provider, String version) {
        return sdk == 29 && emulator && "com.android.webview".equals(provider)
                && version != null && version.startsWith("74.");
    }

    public static boolean canRecoverAospSettingsRaster(int sdk, boolean emulator,
            String provider, String version, boolean attempted, boolean valid,
            boolean verified, boolean foreground, String sampledUrl, String currentUrl,
            long ageMs) {
        return affectedAospSettingsRaster(sdk, emulator, provider, version)
                && ("https://localhost/#/settings".equals(currentUrl)
                    || "http://localhost/#/settings".equals(currentUrl))
                && currentUrl.equals(sampledUrl) && foreground
                && canSchedulePaint(valid, verified, attempted, ageMs);
    }

    public static boolean canRetryPaintCopy(boolean transientFailure, boolean attempted, long ageMs) {
        return transientFailure && !attempted && ageMs >= 0 && ageMs < 40_000L;
    }

    /** Missing/temporarily unusable sample bounds must not permanently
     * abandon the first-paint check after a valid layout cancelled boot
     * recovery. At most one prerequisite retry per Activity, in foreground,
     * within the existing sampling deadline. No classification or reload. */
    public static boolean canRetryPaintPrerequisites(boolean attempted, boolean valid,
            boolean verified, boolean foreground, long ageMs) {
        return !attempted && foreground && canSchedulePaint(valid, verified, false, ageMs);
    }

    /** A measured missing-tab sample is not a missing prerequisite. Give it
     * one separate confirmation per Activity, within the original deadline.
     * This does not authorize recovery by itself or grant another reload. */
    public static boolean canConfirmMissingTabs(boolean confirmationUsed, boolean valid,
            boolean verified, boolean foreground, long ageMs) {
        return !confirmationUsed && foreground && canSchedulePaint(valid, verified, false, ageMs);
    }

    /** Two negative samples must refer to the same actual window and
     * measured layout, rather than merely the same Activity. */
    public static boolean sameNegativePaintEvidence(long previousGeneration, long currentGeneration,
            String previousLayout, String currentLayout) {
        return previousGeneration >= 0 && previousGeneration == currentGeneration
                && previousLayout != null && previousLayout.equals(currentLayout);
    }

    /** Geometry cannot dismiss recovery after confirmed blank pixels or explicit Retry. */
    public static boolean canAcceptLayoutDuringRecovery(boolean confirmedBlank,
                                                        boolean manualRetryInProgress) {
        return !confirmedBlank && !manualRetryInProgress;
    }

    /** Renew the existing first-paint observation budget only for a real
     * startup document replacement. A verified interactive Activity must
     * never regain eligibility for automatic blank-frame recovery. */
    public static long nextPaintAttemptStart(long previous, long now, boolean verified) {
        return !verified && now >= previous ? now : previous;
    }

    /** The absence of a confirmed PixelCopy sample is not a blank verdict.
     * After the original first-paint deadline, offer a non-modal, explicitly
     * user-controlled retry only on an untouched foreground home document.
     * No automatic reload, no extra sample budget, no private route. */
    public static boolean canOfferUnverifiedPaintRetry(int sdk, boolean acceptedLayout,
            boolean paintVerified, boolean interacted, boolean foreground, String url, long ageMs) {
        return sdk >= 26 && acceptedLayout && !paintVerified && !interacted
                && foreground && isInitialGalleryUrl(url) && ageMs >= 45_000L;
    }

    /** A pending earliest paint check must not be pushed back by layout churn. */
    public static boolean canSchedulePaint(boolean valid, boolean verified,
                                           boolean scheduled, long ageMs) {
        return valid && !verified && !scheduled && ageMs >= 0 && ageMs < 40_000L;
    }

    /** A previous healthy layout must not authorize a fresh paint recovery
     * when the current UI is explicitly reporting invalid geometry. */
    public static boolean canSamplePaint(boolean mounted, boolean currentLayoutValid) {
        return mounted && currentLayoutValid;
    }

    /** A queued layout receipt from a retired native window must not
     * cancel the current startup watchdog. */
    public static boolean isCurrentLayoutReceipt(long receivedGeneration, long currentGeneration,
                                                 boolean resumed) {
        return resumed && receivedGeneration == currentGeneration;
    }

    /** Resumed alone does not mean the gallery owns the foreground window. */
    public static boolean isCurrentFocusedLayoutReceipt(long receivedGeneration,
            long currentGeneration, boolean resumed, boolean focused) {
        return focused && isCurrentLayoutReceipt(receivedGeneration, currentGeneration, resumed);
    }

    /** Distinguish real foreground loss from a stale queued receipt after regain. */
    public static String layoutReceiptRejection(long received, long current,
                                                boolean resumed, boolean focused) {
        if (!resumed || !focused) return "LAYOUT_WINDOW_INACTIVE";
        return isCurrentLayoutReceipt(received, current, resumed)
                ? null : "LAYOUT_WINDOW_STALE";
    }

    /** Actual measured insets must belong to the same native window as the receipt. */
    public static boolean isMeasuredWindowCurrent(double measured, long current) {
        return current > 0 && measured == current;
    }

    /** Independently apply the same geometry contract as assessGalleryLayout.
     * The transport's "OK" string alone is not evidence of valid dimensions. */
    public static boolean validGalleryGeometry(double[] v, double links,
                                               boolean measured, boolean keyboard) {
        if (v == null || v.length != 14 || links != 3 || !measured || keyboard) return false;
        for (double value : v)
            if (Double.isNaN(value) || Double.isInfinite(value)) return false;
        // viewport w/h, nav bottom/w/h, inner bottom/left/right,
        // minimum link w/h, maximum link bottom, min left/max right,
        // content top relative to safe top (difference).
        return v[0] >= 100 && v[1] >= 100 && v[3] >= 100 && v[4] >= 36
                && v[2] >= 0 && v[2] <= v[1] + 3
                && v[3] <= v[0] + 3 && v[4] <= v[2] + 3
                && v[5] >= v[2] - v[4] - 3 && v[5] <= v[2] + 3
                && v[6] >= -3 && v[7] <= v[0] + 3 && v[7] >= v[6]
                && v[11] <= v[12] && v[10] >= v[2] - v[4] - 3
                && v[8] >= 48 && v[9] >= 48 && v[10] <= v[5] + 3
                && v[11] >= v[6] - 3 && v[12] <= v[7] + 3 && v[13] >= -3;
    }

    /** A queued system command must belong to both its plugin foreground
     * epoch and the Activity's actual window generation. */
    public static boolean isCurrentSystemWindow(long requestEpoch, long currentEpoch,
            long requestWindow, long currentWindow, boolean foreground) {
        return foreground && requestEpoch == currentEpoch && requestWindow == currentWindow;
    }

    /** Equal inset values in a new actual window are a new OS event. */
    public static boolean shouldPublishInsets(String signature, String previous,
            long generation, long previousGeneration) {
        return generation != previousGeneration || !signature.equals(previous);
    }

    /** Only a sample of the current focused startup window can drive recovery. */
    public static boolean isCurrentPaintSample(long sampleGeneration, long currentGeneration,
            int sampleWidth, int sampleHeight, int currentWidth, int currentHeight,
            boolean focused, long startupAgeMs) {
        return focused && startupAgeMs >= 0 && startupAgeMs <= 45_000L
                && sampleGeneration == currentGeneration
                && sampleWidth == currentWidth && sampleHeight == currentHeight
                && currentWidth >= 100 && currentHeight >= 100;
    }

    public static boolean trySoftwareFallback(
            int webProgress, boolean hasValidatedReactGeometry, boolean alreadyAttempted,
            boolean emulator) {
        // Keep the experimental software compositor off real phones.
        return emulator && webProgress >= 90 && !hasValidatedReactGeometry && !alreadyAttempted;
    }
}
