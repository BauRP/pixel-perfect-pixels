package app.lovable.privacygallery;

/** A single Android permission dialog owns a single outstanding PluginCall.
 * Other requests are answered with the current state, without interrupting
 * the original pending permission callback. */
public final class MediaPermissionDialogPolicy {
    private MediaPermissionDialogPolicy() {}

    /** A first permission prompt may have no grant at all; only the
     * original grant fingerprint/lifecycle, not an existing grant, matters. */
    static boolean canLaunchUnderOriginalAccess(int grants, long epoch,
            int currentGrants, long currentEpoch, boolean anotherDialogPending, boolean foreground) {
        return MediaAccessPolicy.isSameAccess(grants, epoch, currentGrants, currentEpoch,
                anotherDialogPending, foreground);
    }

    static boolean shouldLaunchDialog(String state, boolean reselect,
                                      boolean anotherDialogPending, boolean activityExists) {
        if (!activityExists || anotherDialogPending) return false;
        if ("granted".equals(state)) return false;
        if ("partial".equals(state) && !reselect) return false;
        return true;
    }
}
