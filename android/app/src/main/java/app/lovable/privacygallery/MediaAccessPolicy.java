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

    static boolean isSameAccess(int before, long beforeEpoch, int after, long afterEpoch,
                                boolean permissionDialogOpen) {
        return isSameAccess(before, beforeEpoch, after, afterEpoch, permissionDialogOpen, true);
    }

    static boolean isSameAccess(int before, long beforeEpoch, int after, long afterEpoch,
                                boolean permissionDialogOpen, boolean foreground) {
        return foreground && before == after && beforeEpoch == afterEpoch && !permissionDialogOpen;
    }
}
