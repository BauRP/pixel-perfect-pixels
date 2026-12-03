package app.lovable.privacygallery;

import android.net.Uri;
import android.os.Environment;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import org.junit.Test;
import org.junit.runner.RunWith;

import java.io.File;
import static org.junit.Assert.*;

/** Does not create or delete user media. Input validation only. */
@RunWith(AndroidJUnit4.class)
public class PublicMediaDeletionPolicyTest {
    @Test public void acceptsActualPublicPhotoVideoAndFileIds() {
        assertTrue(PublicMediaDeletionPolicy.isPublicMediaUri(
                Uri.parse("content://media/external/file/123")));
        assertTrue(PublicMediaDeletionPolicy.isPublicMediaUri(
                Uri.parse("content://media/external/images/media/7")));
        assertTrue(PublicMediaDeletionPolicy.isPublicMediaUri(
                Uri.parse("content://media/external_primary/video/media/98")));
    }

    @Test public void mapsScannerRowsOnlyToTheirRealMediaCollection() {
        Uri file = Uri.parse("content://media/external_primary/file/123");
        assertEquals("content://media/external_primary/images/media/123",
                PublicMediaDeletionPolicy.typedMediaUri(file, 1).toString());
        assertEquals("content://media/external_primary/video/media/123",
                PublicMediaDeletionPolicy.typedMediaUri(file, 3).toString());
        assertNull(PublicMediaDeletionPolicy.typedMediaUri(file, 0));
        assertNull(PublicMediaDeletionPolicy.typedMediaUri(file, 2));
        assertNull(PublicMediaDeletionPolicy.typedMediaUri(
                Uri.parse("content://media/external/images/media/7"), 3));
        assertNull(PublicMediaDeletionPolicy.typedMediaUri(
                Uri.parse("content://private.app/files/1"), 1));
    }

    @Test public void typedRequestsCheckTheUnderlyingRowAndKeepVolumeIdentity() {
        Uri photo = Uri.parse("content://media/external_primary/images/media/17");
        Uri video = Uri.parse("content://media/external_ABCD-1234/video/media/17");
        assertEquals("content://media/external_primary/file/17",
                PublicMediaDeletionPolicy.filesMediaUri(photo).toString());
        assertEquals("content://media/external_ABCD-1234/file/17",
                PublicMediaDeletionPolicy.filesMediaUri(video).toString());
        assertEquals(photo, PublicMediaDeletionPolicy.typedMediaUri(photo, 1));
        assertNull(PublicMediaDeletionPolicy.typedMediaUri(photo, 3));
        assertNull(PublicMediaDeletionPolicy.typedMediaUri(video, 1));
        assertNull(PublicMediaDeletionPolicy.filesMediaUri(Uri.parse("content://private.app/files/17")));
    }

    @Test public void rejectsPrivateProvidersMalformedIdsAndQueryParameters() {
        for (String address : new String[] {
                "content://private.app/files/1",
                "content://media/external/file/../1",
                "content://media/external/file/not-id",
                "content://media/external/file/1?delete=true",
                "content://media/internal/file/8",
                "content://media/external/file/0",
                "content://media/external/file/0001",
                "content://media/external_/file/1",
                "content://media/external/file/%31",
                "content://media/external//file/1",
                "content://media/external/images/media/1/extra",
                "content://media/external/downloads/9",
                "file:///storage/emulated/0/photo.jpg"
        }) assertFalse(address, PublicMediaDeletionPolicy.isPublicMediaUri(Uri.parse(address)));
    }

    @Test public void rejectsMultipleAliasesOfOnePublicRowBeforeDeletion() {
        assertFalse(PublicMediaDeletionPolicy.hasDistinctPublicRows(java.util.Arrays.asList(
                "content://media/external_primary/file/17",
                "content://media/external_primary/images/media/17")));
        assertFalse(PublicMediaDeletionPolicy.hasDistinctPublicRows(java.util.Arrays.asList(
                "content://media/external/video/media/4",
                "content://media/external/images/media/4")));
        assertTrue(PublicMediaDeletionPolicy.hasDistinctPublicRows(java.util.Arrays.asList(
                "content://media/external_primary/file/17",
                "content://media/external_ABCD-1234/images/media/17",
                "content://media/external_primary/video/media/18")));
    }

    @Test public void resolvedTargetsCollapseAliasesWithoutMergingVolumes() {
        Uri indexed = Uri.parse("content://media/external/file/17");
        Uri typed = Uri.parse("content://media/external/images/media/17");
        assertEquals(PublicMediaDeletionPolicy.resolvedTargetKey(indexed, null),
                PublicMediaDeletionPolicy.resolvedTargetKey(typed, null));
        assertNotEquals(PublicMediaDeletionPolicy.resolvedTargetKey(indexed, null),
                PublicMediaDeletionPolicy.resolvedTargetKey(
                        Uri.parse("content://media/external_primary/images/media/17"), null));
        String root = Environment.getExternalStorageDirectory().getAbsolutePath();
        String first = PublicMediaDeletionPolicy.resolvedTargetKey(null, root + "/DCIM/a.jpg");
        assertNotNull(first);
        assertEquals(first, PublicMediaDeletionPolicy.resolvedTargetKey(null, root + "/DCIM/./a.jpg"));
        assertNull(PublicMediaDeletionPolicy.resolvedTargetKey(null, root + "/Android/data/app/a.jpg"));
        assertNull(PublicMediaDeletionPolicy.resolvedTargetKey(
                Uri.parse("content://private.app/files/17"), null));
    }

    @Test public void legacyFallbackOnlyAcceptsPublicPhotoAndVideoNames() {
        String root = Environment.getExternalStorageDirectory().getAbsolutePath();
        assertTrue(PublicMediaDeletionPolicy.isUnindexedMediaFile(root + "/DCIM/a.JPG"));
        assertTrue(PublicMediaDeletionPolicy.isUnindexedMediaFile(root + "/Movies/a.MP4"));
        assertFalse(PublicMediaDeletionPolicy.isUnindexedMediaFile(root + "/Download/document.pdf"));
        assertFalse(PublicMediaDeletionPolicy.isUnindexedMediaFile(root + "/DCIM/photo.jpg.txt"));
        assertFalse(PublicMediaDeletionPolicy.isUnindexedMediaFile(root + "/Android/data/app/a.jpg"));
        assertFalse(PublicMediaDeletionPolicy.isUnindexedMediaFile(null));
    }

    @Test public void permitsLegacyPublicPhotosButNeverPrivateOrTraversalPaths() {
        String root = Environment.getExternalStorageDirectory().getAbsolutePath();
        assertTrue(PublicMediaDeletionPolicy.isPublicLegacyFile(
                root + "/DCIM/Camera/photo.jpg"));
        for (String invalid : new String[] {
                "/data/user/0/app.lovable.privacygallery/files/private.enc",
                "/data/local/tmp/nova-ci.jpg",
                root + "/DCIM/../../private.key",
                root + "/Android/data/other.app/files/private.png",
                root + "/Android/obb/other.app/private.mp4",
                root + "/ANDROID/DATA/other.app/private.jpg",
                root + "/android/OBB/other.app/private.mp4",
                root + "/android/MEDIA/other.app/private.jpg",
                "/"
        }) assertFalse(invalid, PublicMediaDeletionPolicy.isPublicLegacyFile(invalid));
    }
}
