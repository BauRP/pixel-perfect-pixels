package app.lovable.privacygallery;

import android.database.Cursor;

/** Treat an unavailable MediaStore query as unknown, never as evidence that
 * a public photo was actually deleted or that a whole album is empty. */
final class MediaStoreCursorPolicy {
    private MediaStoreCursorPolicy() {}

    static boolean isPresentOrUnknown(Cursor cursor) {
        return isPresentOrUnknown(cursor, true);
    }

    static boolean isPresentOrUnknown(Cursor cursor, boolean fullReadAccess) {
        return !fullReadAccess || cursor == null || cursor.moveToFirst();
    }

    // -1: confirmed empty, 0: unknown/ambiguous, positive: exactly one row.
    // Unknown access or duplicate matches never authorize raw deletion.
    static long uniqueDeletionRowId(Cursor cursor, boolean fullReadAccess) {
        if (!fullReadAccess || cursor == null) return 0L;
        if (!cursor.moveToFirst()) return -1L;
        if (cursor.isNull(0)) return 0L;
        long id = cursor.getLong(0);
        return id > 0L && !cursor.moveToNext() ? id : 0L;
    }

    /** The provider must return the exact requested row before a
     * destructive operation can use its reported media type. */
    static int uniqueMediaType(Cursor cursor, long expectedId) {
        if (expectedId <= 0 || cursor == null || !cursor.moveToFirst()
                || cursor.isNull(0) || cursor.isNull(1) || cursor.getLong(0) != expectedId)
            return 0;
        int type = cursor.getInt(1);
        return !cursor.moveToNext() ? type : 0;
    }

    /** A lost publication response is not evidence that the row stayed private. */
    static boolean mayDiscardIncompleteWrite(boolean publicationAttempted) {
        return !publicationAttempted;
    }

    /** A successful update count alone is not proof that a pending row
     * actually became public. Require the exact row and explicit pending=0.
     */
    static boolean isConfirmedPublished(Cursor cursor, long expectedId) {
        return expectedId > 0 && cursor != null && cursor.moveToFirst()
                && !cursor.isNull(0) && !cursor.isNull(1)
                && cursor.getLong(0) == expectedId && cursor.getInt(1) == 0
                && !cursor.moveToNext();
    }

    /** A public row in a different album is not a successful restore receipt.
     * MediaStore may append one trailing slash to RELATIVE_PATH. */
    static boolean isConfirmedPublishedInAlbum(Cursor cursor, long expectedId, String expectedAlbum) {
        if (expectedId <= 0 || expectedAlbum == null || expectedAlbum.isEmpty()
                || cursor == null || !cursor.moveToFirst() || cursor.isNull(0)
                || cursor.isNull(1) || cursor.isNull(2)
                || cursor.getLong(0) != expectedId || cursor.getInt(1) != 0)
            return false;
        String actual = cursor.getString(2);
        return (expectedAlbum.equals(actual) || (expectedAlbum + "/").equals(actual))
                && !cursor.moveToNext();
    }

    /** Corrupt OEM rows are discarded individually, not treated as proof
     * the entire gallery is empty. ContentUris requires a positive row ID. */
    static boolean isValidMediaRow(long id, String name) {
        return id > 0L && name != null && !name.trim().isEmpty();
    }

    /** OEM MediaStore providers may omit MIME even for real image/video rows. */
    static String mimeOrEmpty(String mime) {
        return mime == null ? "" : mime;
    }
}
