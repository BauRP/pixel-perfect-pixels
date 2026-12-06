package app.lovable.privacygallery;

/** Exact grant fingerprint, separate from the coarse UI permission label.
 * Android 14+ selected media and single-kind grants may share "partial".
 * A change of grant bits or an in-app permission dialog invalidates work
 * started under the previous selection, even if its UI label is unchanged.
 */
final class MediaAccessPolicy {
    private MediaAccessPolicy() {}
    static final int LEGACY = 1;
    static final int IMAGES = 2;
    static final int VIDEOS = 4;
    static final int SELECTED = 8;
    static final int ALL_FILES = 16;

    static String grantedState(int grants) {
        if ((grants & LEGACY) != 0 || (grants & (IMAGES | VIDEOS)) == (IMAGES | VIDEOS))
            return "granted";
        if ((grants & (IMAGES | VIDEOS | SELECTED)) != 0) return "partial";
        if ((grants & ALL_FILES) != 0) return "granted";
        return null;
    }

    /** Public read admission must retain the grant/epoch captured by the
     * bridge caller, not borrow a newer grant when a worker finally starts. */
    static boolean canReadPublicMedia(int before, long beforeEpoch, int after, long afterEpoch,
                                      boolean permissionDialogOpen, boolean foreground) {
        return grantedState(before) != null
                && isSameAccess(before, beforeEpoch, after, afterEpoch, permissionDialogOpen, foreground);
    }

    /** Destructive selection preflight expires on access/lifecycle changes.
     * Partial grants still allow explicitly selected, provider-checked rows. */
    static boolean canUseDeletionSelection(int before, long beforeEpoch, int after, long afterEpoch,
                                           boolean permissionDialogOpen, boolean foreground) {
        return grantedState(before) != null
                && isSameAccess(before, beforeEpoch, after, afterEpoch, permissionDialogOpen, foreground);
    }

    /** A truncated scan is never a successful index, even if its original
     * access is restored before the final query receipt. */
    static boolean canPublishCompletedScan(boolean interrupted, boolean samePermission,
                                           boolean originalAccessCurrent) {
        return !interrupted && samePermission && originalAccessCurrent;
    }

    /** A returned confirmation must not let a new grant impersonate the
     * original selection. Direct deletes have no separate dialog fingerprint. */
    static boolean canVerifyConfirmedDeletion(Integer originalGrants, int currentGrants,
                                               boolean permissionDialogOpen) {
        return !permissionDialogOpen && "granted".equals(grantedState(currentGrants))
                && (originalGrants == null || originalGrants == currentGrants);
    }

    /** A zero-row direct delete must not borrow a newer grant/epoch when
     * its absence query starts. Unlike OS-confirmed deletion, there was no
     * user consent dialog to justify any lifecycle transition. */
    static boolean canVerifyDirectAbsence(int originalGrants, long originalEpoch,
            int currentGrants, long currentEpoch, boolean permissionDialogOpen, boolean foreground) {
        return foreground && canConfirmAbsence(originalGrants, originalEpoch,
                currentGrants, currentEpoch, permissionDialogOpen);
    }

    /** A missing row is deletion evidence only under stable full access.
     * Unlike thumbnails, system deletion verification may run before resume. */
    static boolean canConfirmAbsence(int before, long beforeEpoch, int after, long afterEpoch,
                                     boolean permissionDialogOpen) {
        return "granted".equals(grantedState(before))
                && isSameAccess(before, beforeEpoch, after, afterEpoch, permissionDialogOpen);
    }

    static boolean isSameAccess(int before, long beforeEpoch, int after, long afterEpoch,
                                boolean permissionDialogOpen) {
        return isSameAccess(before, beforeEpoch, after, afterEpoch, permissionDialogOpen, true);
    }

    static boolean isSameAccess(int before, long beforeEpoch, int after, long afterEpoch,
                                boolean permissionDialogOpen, boolean foreground) {
        return foreground && before == after && beforeEpoch == afterEpoch && !permissionDialogOpen;
    }
}
