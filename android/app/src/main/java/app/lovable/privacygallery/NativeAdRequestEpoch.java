package app.lovable.privacygallery;

/** A callback belongs to exactly one native load. Cancellation or teardown
 * invalidates that load without allowing an old SDK callback to replace a new ad. */
final class NativeAdRequestEpoch {
    private final java.util.concurrent.atomic.AtomicLong generation =
            new java.util.concurrent.atomic.AtomicLong();
    long begin() { return generation.incrementAndGet(); }
    void invalidate() { generation.incrementAndGet(); }
    boolean isCurrent(long token) { return generation.get() == token; }
}
