package app.lovable.privacygallery;

/** Google native ads expire after an hour. Use elapsed time, not wall time. */
final class NativeAdCacheLifetime {
    static final long MAX_AGE_MS = 60L * 60L * 1000L;
    private NativeAdCacheLifetime() {}

    static boolean expired(long loadedAt, long now) {
        return loadedAt < 0 || now < loadedAt || now - loadedAt >= MAX_AGE_MS;
    }
}
