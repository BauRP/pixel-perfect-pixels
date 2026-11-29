package app.lovable.privacygallery;

import org.junit.Test;
import static org.junit.Assert.*;

public final class RestoreLengthPolicyTest {
    @Test public void acceptsSmallAndLargeJsonIntegersWithoutTruncation() {
        assertEquals(3L, RestoreLengthPolicy.requirePositiveLength(Integer.valueOf(3)));
        assertEquals(3000000000L, RestoreLengthPolicy.requirePositiveLength(Long.valueOf(3000000000L)));
        assertEquals(42L, RestoreLengthPolicy.requirePositiveLength(Double.valueOf(42)));
    }

    @Test public void rejectsInvalidPresentValuesRatherThanBypassingVerification() {
        for (Object value : new Object[] {null, "3", true, 0, -1, 1.5,
                Double.NaN, Double.POSITIVE_INFINITY, 9007199254740992L}) {
            try {
                RestoreLengthPolicy.requirePositiveLength(value);
                fail("Invalid length accepted");
            } catch (IllegalArgumentException expected) { }
        }
    }
}
