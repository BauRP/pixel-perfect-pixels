package app.lovable.privacygallery;

/** Bounds-only sampling policy, shared with JVM tests. */
final class WallpaperSamplePolicy {
    private WallpaperSamplePolicy() {}
    private static final int MAX_EDGE = 2560;
    static int sampleSize(int width, int height) {
        if (width <= 0 || height <= 0) return 0;
        long longest = Math.max(width, height);
        int sample = 1;
        while ((longest + sample - 1L) / sample > MAX_EDGE) sample *= 2;
        return sample;
    }
}
