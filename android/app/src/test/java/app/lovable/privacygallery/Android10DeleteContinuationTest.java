package app.lovable.privacygallery;

import org.junit.Test;
import static org.junit.Assert.assertEquals;

public class Android10DeleteContinuationTest {
    @Test public void advancesOnlyAfterAConfirmedApprovedDeletion() {
        assertEquals(1, Android10DeleteContinuation.nextPromptIndex(0, 3, true, true));
        assertEquals(2, Android10DeleteContinuation.nextPromptIndex(1, 3, true, true));
        assertEquals(-1, Android10DeleteContinuation.nextPromptIndex(2, 3, true, true));
        assertEquals(-1, Android10DeleteContinuation.nextPromptIndex(0, 3, false, false));
        assertEquals(-1, Android10DeleteContinuation.nextPromptIndex(0, 3, false, true));
        assertEquals(-1, Android10DeleteContinuation.nextPromptIndex(0, 3, true, false));
        assertEquals(-1, Android10DeleteContinuation.nextPromptIndex(-1, 3, true, true));
        assertEquals(-1, Android10DeleteContinuation.nextPromptIndex(0, 0, true, true));
    }
}
