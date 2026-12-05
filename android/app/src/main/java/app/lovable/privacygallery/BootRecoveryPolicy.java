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
