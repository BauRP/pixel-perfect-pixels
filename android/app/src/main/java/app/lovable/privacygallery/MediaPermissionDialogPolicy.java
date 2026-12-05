package app.lovable.privacygallery;

/** A single Android permission dialog owns a single outstanding PluginCall.
 * Concurrent bridge callers must not receive a premature completed
 * decision or interrupt the original pending permission callback. */
public final class MediaPermissionDialogPolicy {
    private MediaPermissionDialogPolicy() {}

    /** A first permission prompt may have no grant at all; only the
     * original grant fingerprint/lifecycle, not an existing grant, matters. */
    static boolean canLaunchUnderOriginalAccess(int grants, long epoch,
            int currentGrants, long currentEpoch, boolean anotherDialogPending, boolean foreground) {
        return MediaAccessPolicy.isSameAccess(grants, epoch, currentGrants, currentEpoch,
                anotherDialogPending, foreground);
    }

    /** A completed Android decision must cover the exact requested media
     * permissions once each. Unknown result codes or a truncated callback
     * are not proof of an actual user decision. */
    static boolean hasCompletedResult(String[] expected, String[] permissions, int[] grantResults) {
        if (expected == null || permissions == null || grantResults == null ||
                expected.length == 0 || permissions.length != expected.length ||
                permissions.length != grantResults.length) return false;
        java.util.Set<String> remaining = new java.util.HashSet<>(java.util.Arrays.asList(expected));
        if (remaining.size() != expected.length || remaining.contains(null)) return false;
        for (int i = 0; i < permissions.length; i++) {
            if (!remaining.remove(permissions[i]) ||
                    (grantResults[i] != android.content.pm.PackageManager.PERMISSION_GRANTED &&
                     grantResults[i] != android.content.pm.PackageManager.PERMISSION_DENIED)) return false;
        }
        return remaining.isEmpty();
    }

    static boolean shouldLaunchDialog(String state, boolean reselect,
                                      boolean anotherDialogPending, boolean activityExists) {
        if (!activityExists || anotherDialogPending) return false;
        if ("granted".equals(state)) return false;
        if ("partial".equals(state) && !reselect) return false;
        return true;
    }
}
