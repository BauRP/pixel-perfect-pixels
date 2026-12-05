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

    /** Empty/mismatched arrays are an interrupted request, not denial. */
    static boolean hasCompletedResult(String[] permissions, int[] grantResults) {
        return permissions != null && grantResults != null &&
                permissions.length > 0 && permissions.length == grantResults.length;
    }

    static boolean shouldLaunchDialog(String state, boolean reselect,
                                      boolean anotherDialogPending, boolean activityExists) {
        if (!activityExists || anotherDialogPending) return false;
        if ("granted".equals(state)) return false;
        if ("partial".equals(state) && !reselect) return false;
        return true;
    }
}
