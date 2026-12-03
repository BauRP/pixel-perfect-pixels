package app.lovable.privacygallery;

import org.junit.Test;
import static org.junit.Assert.assertEquals;

public class Android10DeleteContinuationTest {
    @Test public void changedOrMissingGrantCannotAuthorizeAnotherPrompt() {
        int legacy = MediaAccessPolicy.LEGACY;
        org.junit.Assert.assertTrue(Android10DeleteContinuation.canContinueAccess(legacy, legacy, false));
        org.junit.Assert.assertFalse(Android10DeleteContinuation.canContinueAccess(legacy, 0, false));
        org.junit.Assert.assertFalse(Android10DeleteContinuation.canContinueAccess(legacy, legacy, true));
        org.junit.Assert.assertFalse(Android10DeleteContinuation.canContinueAccess(0, 0, false));
    }

    @Test public void approvedCurrentRowStillRequiresUnchangedAccess() {
        int legacy = MediaAccessPolicy.LEGACY;
        org.junit.Assert.assertTrue(Android10DeleteContinuation.canExecuteApprovedRow(true, legacy, legacy, false));
        org.junit.Assert.assertFalse(Android10DeleteContinuation.canExecuteApprovedRow(false, legacy, legacy, false));
        org.junit.Assert.assertFalse(Android10DeleteContinuation.canExecuteApprovedRow(true, legacy, 0, false));
        org.junit.Assert.assertFalse(Android10DeleteContinuation.canExecuteApprovedRow(true, legacy, legacy, true));
    }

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
