package app.lovable.privacygallery;

import android.database.MatrixCursor;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import org.junit.Test;
import org.junit.runner.RunWith;
import static org.junit.Assert.*;

/** Synthetic cursor records only; no real user's photos are opened/deleted. */
@RunWith(AndroidJUnit4.class)
public class MediaStoreCursorPolicyTest {
    @Test public void absentCursorDoesNotConfirmDeletion() {
        assertTrue(MediaStoreCursorPolicy.isPresentOrUnknown(null));
    }
    @Test public void emptyAndPopulatedCursorsHaveDifferentDeletionOutcomes() {
        try (MatrixCursor cursor = new MatrixCursor(new String[] { "_id" })) {
            assertFalse(MediaStoreCursorPolicy.isPresentOrUnknown(cursor));
        }
        try (MatrixCursor cursor = new MatrixCursor(new String[] { "_id" })) {
            cursor.addRow(new Object[] { 17L });
            assertTrue(MediaStoreCursorPolicy.isPresentOrUnknown(cursor));
        }
    }
    @Test public void restrictedMediaAccessCannotProveDeletion() {
        try (MatrixCursor cursor = new MatrixCursor(new String[] { "_id" })) {
            assertTrue(MediaStoreCursorPolicy.isPresentOrUnknown(cursor, false));
            assertFalse(MediaStoreCursorPolicy.isPresentOrUnknown(cursor, true));
        }
        assertTrue(MediaStoreCursorPolicy.isPresentOrUnknown(null, true));
    }
    @Test public void legacyDeletionLookupDistinguishesAbsentUnknownAndUnique() {
        assertEquals(0L, MediaStoreCursorPolicy.uniqueDeletionRowId(null, true));
        try (MatrixCursor cursor = new MatrixCursor(new String[] { "_id" })) {
            assertEquals(0L, MediaStoreCursorPolicy.uniqueDeletionRowId(cursor, false));
            assertEquals(-1L, MediaStoreCursorPolicy.uniqueDeletionRowId(cursor, true));
            cursor.addRow(new Object[] { 17L });
            assertEquals(0L, MediaStoreCursorPolicy.uniqueDeletionRowId(cursor, false));
            assertEquals(17L, MediaStoreCursorPolicy.uniqueDeletionRowId(cursor, true));
            cursor.addRow(new Object[] { 18L });
            assertEquals(0L, MediaStoreCursorPolicy.uniqueDeletionRowId(cursor, true));
        }
        for (Object bad : new Object[] { null, 0L, -7L }) {
            try (MatrixCursor cursor = new MatrixCursor(new String[] { "_id" })) {
                cursor.addRow(new Object[] { bad });
                assertEquals(0L, MediaStoreCursorPolicy.uniqueDeletionRowId(cursor, true));
            }
        }
    }
    @Test public void rejectsOnlyCorruptMediaRows() {
        assertFalse(MediaStoreCursorPolicy.isValidMediaRow(0L, "photo.jpg"));
        assertFalse(MediaStoreCursorPolicy.isValidMediaRow(-3L, "photo.jpg"));
        assertFalse(MediaStoreCursorPolicy.isValidMediaRow(9L, null));
        assertFalse(MediaStoreCursorPolicy.isValidMediaRow(9L, "  "));
        assertTrue(MediaStoreCursorPolicy.isValidMediaRow(9L, "photo.jpg"));
        assertTrue(MediaStoreCursorPolicy.isValidMediaRow(109L, "clip.mp4"));
    }
    @Test public void missingMimeRetainsValidProviderRow() {
        assertEquals("", MediaStoreCursorPolicy.mimeOrEmpty(null));
        assertEquals("image/heic", MediaStoreCursorPolicy.mimeOrEmpty("image/heic"));
    }
    @Test public void uncertainPublicationNeverAuthorizesCleanup() {
        assertTrue(MediaStoreCursorPolicy.mayDiscardIncompleteWrite(false));
        assertFalse(MediaStoreCursorPolicy.mayDiscardIncompleteWrite(true));
    }

    @Test public void publicationRequiresExactUniqueVisibleRow() {
        assertFalse(MediaStoreCursorPolicy.isConfirmedPublished(null, 7));
        try (android.database.MatrixCursor rows = new android.database.MatrixCursor(new String[]{"_id", "is_pending"})) {
            assertFalse(MediaStoreCursorPolicy.isConfirmedPublished(rows, 7));
            rows.addRow(new Object[]{7L, 0});
            assertTrue(MediaStoreCursorPolicy.isConfirmedPublished(rows, 7));
            assertFalse(MediaStoreCursorPolicy.isConfirmedPublished(rows, 8));
            rows.addRow(new Object[]{7L, 0});
            assertFalse(MediaStoreCursorPolicy.isConfirmedPublished(rows, 7));
        }
        for (Object pending : new Object[]{1, null, -1}) {
            try (android.database.MatrixCursor rows = new android.database.MatrixCursor(new String[]{"_id", "is_pending"})) {
                rows.addRow(new Object[]{7L, pending});
                assertFalse(MediaStoreCursorPolicy.isConfirmedPublished(rows, 7));
            }
        }
    }
    @Test public void publicationRequiresOriginalAlbum() {
        for (String actual : new String[]{"DCIM/Camera", "DCIM/Camera/", "Pictures", null,
                "DCIM/Camera//", "DCIM/Camera2"}) {
            try (MatrixCursor cursor = new MatrixCursor(new String[]{"_id", "is_pending", "relative_path"})) {
                cursor.addRow(new Object[]{7L, 0, actual});
                assertEquals("DCIM/Camera".equals(actual) || "DCIM/Camera/".equals(actual),
                        MediaStoreCursorPolicy.isConfirmedPublishedInAlbum(cursor, 7, "DCIM/Camera"));
            }
        }
        try (MatrixCursor cursor = new MatrixCursor(new String[]{"_id", "is_pending", "relative_path"})) {
            cursor.addRow(new Object[]{7L, 0, "DCIM/Camera/"});
            cursor.addRow(new Object[]{7L, 0, "DCIM/Camera/"});
            assertFalse(MediaStoreCursorPolicy.isConfirmedPublishedInAlbum(cursor, 7, "DCIM/Camera"));
        }
    }

    @Test public void earlierPublicationDoesNotProveFinalAlbumAfterReadback() {
        String[] columns = {"_id", "is_pending", "relative_path"};
        try (MatrixCursor initial = new MatrixCursor(columns);
             MatrixCursor moved = new MatrixCursor(columns);
             MatrixCursor pending = new MatrixCursor(columns)) {
            initial.addRow(new Object[]{7L, 0, "DCIM/Camera/"});
            moved.addRow(new Object[]{7L, 0, "Pictures/"});
            pending.addRow(new Object[]{7L, 1, "DCIM/Camera/"});
            assertTrue(MediaStoreCursorPolicy.isConfirmedPublishedInAlbum(initial, 7, "DCIM/Camera"));
            assertFalse(MediaStoreCursorPolicy.isConfirmedPublishedInAlbum(moved, 7, "DCIM/Camera"));
            assertFalse(MediaStoreCursorPolicy.isConfirmedPublishedInAlbum(pending, 7, "DCIM/Camera"));
        }
    }

    @Test public void destructiveTypeLookupRequiresExactUniqueRow() {
        assertEquals(0, MediaStoreCursorPolicy.uniqueMediaType(null, 17));
        try (MatrixCursor cursor = new MatrixCursor(new String[] {"_id", "media_type"})) {
            assertEquals(0, MediaStoreCursorPolicy.uniqueMediaType(cursor, 17));
            cursor.addRow(new Object[]{17L, 1});
            assertEquals(1, MediaStoreCursorPolicy.uniqueMediaType(cursor, 17));
            assertEquals(0, MediaStoreCursorPolicy.uniqueMediaType(cursor, 18));
            cursor.addRow(new Object[]{17L, 1});
            assertEquals(0, MediaStoreCursorPolicy.uniqueMediaType(cursor, 17));
        }
        for (Object[] row : new Object[][]{{null, 1}, {17L, null}, {18L, 1}}) {
            try (MatrixCursor cursor = new MatrixCursor(new String[]{"_id", "media_type"})) {
                cursor.addRow(row);
                assertEquals(0, MediaStoreCursorPolicy.uniqueMediaType(cursor, 17));
            }
        }
    }
}
