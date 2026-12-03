package app.lovable.privacygallery;

/** A next prompt is authorized only after the preceding approved row
 * was actually removed. Cancellation or uncertain deletion stops the batch. */
final class Android10DeleteContinuation {
    private Android10DeleteContinuation() {}

    static boolean canContinueAccess(int originalGrants, int currentGrants, boolean permissionDialogOpen) {
        return originalGrants == currentGrants && !permissionDialogOpen
                && MediaAccessPolicy.grantedState(originalGrants) != null;
    }

    static boolean canExecuteApprovedRow(boolean approved, int originalGrants,
                                          int currentGrants, boolean permissionDialogOpen) {
        return approved && canContinueAccess(originalGrants, currentGrants, permissionDialogOpen);
    }

    static int nextPromptIndex(int index, int count, boolean approved, boolean removed) {
        if (!approved || !removed || index < 0 || index >= count - 1 || count <= 0)
            return -1;
        return index + 1;
    }
}
