package app.lovable.privacygallery;

import androidx.test.ext.junit.runners.AndroidJUnit4;
import org.junit.Test;
import org.junit.runner.RunWith;
import static org.junit.Assert.*;

/** Pure permission policy; no real dialogs, accounts or user storage needed. */
@RunWith(AndroidJUnit4.class)
public class MediaPermissionDialogPolicyTest {
    @Test public void allowsOnlyOneOutstandingRequest() {
        assertTrue(MediaPermissionDialogPolicy.shouldLaunchDialog("prompt", false, false, true));
        assertFalse(MediaPermissionDialogPolicy.shouldLaunchDialog("prompt", false, true, true));
        assertFalse(MediaPermissionDialogPolicy.shouldLaunchDialog("denied", false, true, true));
    }

    @Test public void handlesPartialAccessWithoutRepeatingDialog() {
        assertFalse(MediaPermissionDialogPolicy.shouldLaunchDialog("partial", false, false, true));
        assertTrue(MediaPermissionDialogPolicy.shouldLaunchDialog("partial", true, false, true));
        assertFalse(MediaPermissionDialogPolicy.shouldLaunchDialog("partial", true, true, true));
    }

    @Test public void distinguishesInterruptedAndCompletedPermissionResults() {
        String[] expected = {"images", "videos"};
        assertFalse(MediaPermissionDialogPolicy.hasCompletedResult(expected, null, null));
        assertFalse(MediaPermissionDialogPolicy.hasCompletedResult(expected, new String[0], new int[0]));
        assertFalse(MediaPermissionDialogPolicy.hasCompletedResult(expected, new String[]{"images"}, new int[]{0}));
        assertTrue(MediaPermissionDialogPolicy.hasCompletedResult(new String[]{"images"}, new String[]{"images"}, new int[]{-1}));
        assertTrue(MediaPermissionDialogPolicy.hasCompletedResult(expected, new String[]{"videos","images"}, new int[]{0,-1}));
    }

    @Test public void rejectsDuplicateForeignAndUnknownPermissionResults() {
        String[] expected = {"images", "videos", "selected"};
        assertFalse(MediaPermissionDialogPolicy.hasCompletedResult(expected,
                new String[]{"images","videos","videos"}, new int[]{0,-1,0}));
        assertFalse(MediaPermissionDialogPolicy.hasCompletedResult(expected,
                new String[]{"images","videos","foreign"}, new int[]{0,-1,0}));
        assertFalse(MediaPermissionDialogPolicy.hasCompletedResult(expected,
                new String[]{"images","videos","selected"}, new int[]{0,-1,7}));
        assertTrue(MediaPermissionDialogPolicy.hasCompletedResult(expected,
                new String[]{"images","videos","selected"}, new int[]{-1,-1,0}));
    }

    @Test public void neverRequestsPermissionWithoutForegroundActivity() {
        assertFalse(MediaPermissionDialogPolicy.shouldLaunchDialog("prompt", false, false, false));
        assertFalse(MediaPermissionDialogPolicy.shouldLaunchDialog("granted", true, false, true));
    }
}
