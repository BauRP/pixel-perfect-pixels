package app.lovable.privacygallery;

import org.junit.Test;
import static org.junit.Assert.*;

public class BootRecoveryPolicyTest {
    @Test public void rejectsPaintFromRetiredWindowOrFocus() {
        assertTrue(BootRecoveryPolicy.isCurrentPaintSample(4, 4, 360, 800, 360, 800, true, 8000));
        assertFalse(BootRecoveryPolicy.isCurrentPaintSample(4, 5, 360, 800, 360, 800, true, 8000));
        assertFalse(BootRecoveryPolicy.isCurrentPaintSample(4, 4, 360, 800, 800, 360, true, 8000));
        assertFalse(BootRecoveryPolicy.isCurrentPaintSample(4, 4, 360, 800, 360, 800, false, 8000));
    }

    @Test public void neverRecoversFromExpiredOrUnmeasurableSample() {
        assertTrue(BootRecoveryPolicy.isCurrentPaintSample(4, 4, 360, 800, 360, 800, true, 45000));
        assertFalse(BootRecoveryPolicy.isCurrentPaintSample(4, 4, 360, 800, 360, 800, true, 45001));
        assertFalse(BootRecoveryPolicy.isCurrentPaintSample(4, 4, 0, 800, 0, 800, true, 8000));
    }
    @Test public void retiredLayoutReceiptCannotCancelNewWindowRecovery() {
        assertTrue(BootRecoveryPolicy.isCurrentLayoutReceipt(4, 4, true));
        assertFalse(BootRecoveryPolicy.isCurrentLayoutReceipt(4, 5, true));
        assertFalse(BootRecoveryPolicy.isCurrentLayoutReceipt(4, 4, false));
    }
    @Test public void currentNegativeLayoutRetiresPaintRecoveryDespiteEarlierMount() {
        assertTrue(BootRecoveryPolicy.canSamplePaint(true, true));
        assertFalse(BootRecoveryPolicy.canSamplePaint(true, false));
        assertFalse(BootRecoveryPolicy.canSamplePaint(false, true));
    }
    @Test public void retriesOnlyOneTransientCopyWithinExistingStartupBudget() {
        assertTrue(BootRecoveryPolicy.canRetryPaintCopy(true, false, 39999));
        assertFalse(BootRecoveryPolicy.canRetryPaintCopy(true, true, 1000));
        assertFalse(BootRecoveryPolicy.canRetryPaintCopy(false, false, 1000));
        assertFalse(BootRecoveryPolicy.canRetryPaintCopy(true, false, 40000));
    }
}
