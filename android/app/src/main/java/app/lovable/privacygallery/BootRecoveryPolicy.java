package app.lovable.privacygallery;

/**
 * Startup recovery is intentionally narrow. It never runs for an interactive
 * gallery or photo viewer, only after the native watchdog observed a stalled
 * local URL with no validated UI, and the app remains in the foreground.
 */
public final class BootRecoveryPolicy {
    private BootRecoveryPolicy() {}

    /** Observe API29/33 emulator renderer health without forcing software
     * before first paint. Keep bounded software recovery after proven failure.
     * Previous CI showed early software layer did not fix these blank screens. */
    public static boolean observeLegacyRendererOnEmulator(int sdk, boolean emulator) {
        return emulator && (sdk == 29 || sdk == 33);
    }

    /** One renderer-state draw opportunity on the three reproduced CI
     * images. Real phones and healthy control APIs retain existing behavior. */
    public static boolean shouldRequestStartupVisualState(int sdk, boolean emulator, boolean attempted) {
        return emulator && !attempted && (sdk == 29 || sdk == 30 || sdk == 33);
    }

    public static boolean canRetryPaintCopy(boolean transientFailure, boolean attempted, long ageMs) {
        return transientFailure && !attempted && ageMs >= 0 && ageMs < 40_000L;
    }

    /** A previous healthy layout must not authorize a fresh paint recovery
     * when the current UI is explicitly reporting invalid geometry. */
    public static boolean canSamplePaint(boolean mounted, boolean currentLayoutValid) {
        return mounted && currentLayoutValid;
    }

    /** A queued layout receipt from a retired native window must not
     * cancel the current startup watchdog. */
    public static boolean isCurrentLayoutReceipt(long receivedGeneration, long currentGeneration) {
        return receivedGeneration == currentGeneration;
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
