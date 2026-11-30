package app.lovable.privacygallery;

import org.junit.Test;
import static org.junit.Assert.*;

public class NativeAdCacheLifetimeTest {
    @Test public void expiresAtOneHourAndNotBefore() {
        assertFalse(NativeAdCacheLifetime.expired(100, 100));
        assertFalse(NativeAdCacheLifetime.expired(100, 100 + 3599999L));
        assertTrue(NativeAdCacheLifetime.expired(100, 100 + 3600000L));
        assertTrue(NativeAdCacheLifetime.expired(100, 100 + 7200000L));
    }
    @Test public void rejectsMissingOrReversedClock() {
        assertTrue(NativeAdCacheLifetime.expired(-1, 100));
        assertTrue(NativeAdCacheLifetime.expired(100, 99));
        assertFalse(NativeAdCacheLifetime.expired(0, 100));
    }
}
