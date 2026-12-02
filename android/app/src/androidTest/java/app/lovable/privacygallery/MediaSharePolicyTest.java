package app.lovable.privacygallery;

import android.net.Uri;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import org.junit.Test;
import org.junit.runner.RunWith;
import static org.junit.Assert.*;

/** Pure URI tests: never open or share personal images during CI. */
@RunWith(AndroidJUnit4.class)
public class MediaSharePolicyTest {
    @Test public void acceptsRealMediaStorePhotoAndVideo() {
        assertTrue(MediaSharePolicy.isPublicMediaUri(
                Uri.parse("content://media/external/images/media/123")));
        assertTrue(MediaSharePolicy.isPublicMediaUri(
                Uri.parse("content://media/external_primary/video/media/456")));
    }
    @Test public void rejectsPrivateOrMalformedSources() {
        for (String value : new String[] {
                "file:///storage/emulated/0/DCIM/a.jpg",
                "content://private.example/files/10",
                "content://media/external/images/media/str",
                "content://media/external/images/media/../123",
                "content://media/external/file/123",
                "https://example.com/photo",
                "content://media/external/images/media/10/extra",
                "content://media/external/images/media/1?foo=bar",
                "content://media/external/images/media/1#fragment",
                "content://media/internal/images/media/123",
                "content://media/external/video/media/0",
                "content://media/external/images/media/001",
                "content://media/external/images/media/%31",
                "content://media/external_/images/media/1",
                "content://media/external//images/media/1"
        }) assertFalse(value, MediaSharePolicy.isPublicMediaUri(Uri.parse(value)));
    }
    @Test public void derivesChooserMimeFromEveryValidatedUri() {
        Uri image = Uri.parse("content://media/external/images/media/1");
        Uri video = Uri.parse("content://media/external_primary/video/media/2");
        assertEquals("image/*", MediaSharePolicy.chooserMimeForUris(java.util.Arrays.asList(image)));
        assertEquals("video/*", MediaSharePolicy.chooserMimeForUris(java.util.Arrays.asList(video)));
        assertEquals("*/*", MediaSharePolicy.chooserMimeForUris(java.util.Arrays.asList(image, video)));
    }
    @Test public void singlePublicShareUsesProviderMimeWithoutTrustingCallerHint() {
        Uri image = Uri.parse("content://media/external/images/media/1");
        Uri video = Uri.parse("content://media/external/video/media/2");
        assertEquals("image/jpeg", MediaSharePolicy.chooserMimeForSingle(image, " IMAGE/JPEG "));
        assertEquals("video/mp4", MediaSharePolicy.chooserMimeForSingle(video, "video/mp4"));
        assertEquals("image/*", MediaSharePolicy.chooserMimeForSingle(image, "video/mp4"));
        assertEquals("video/*", MediaSharePolicy.chooserMimeForSingle(video, null));
        assertEquals("image/*", MediaSharePolicy.chooserMimeForSingle(image, "image/jpeg\ntext/plain"));
    }

    @Test public void legacyThumbnailAdmissionNeverConflatesVolumesOrMediaKinds() {
        assertEquals(17L, SecureVaultPlugin.legacyImageThumbnailId(
                Uri.parse("content://media/external/images/media/17")));
        for (String source : new String[] {
                "content://media/external_primary/images/media/17",
                "content://media/external_ABCD-1234/images/media/17",
                "content://media/external/video/media/17",
                "content://media/external/file/17",
                "content://private.example/images/media/17",
                "content://media/external/images/media/17?x=1",
                "content://media/external/images/media/9999999999999999999999"
        }) assertEquals(source, -1L, SecureVaultPlugin.legacyImageThumbnailId(Uri.parse(source)));
    }

    @Test public void legacyVideoThumbnailAdmissionRejectsImageAndDifferentVolumeIds() {
        assertEquals(27L, SecureVaultPlugin.legacyMediaThumbnailId(
                Uri.parse("content://media/external/video/media/27"), true));
        assertEquals(-1L, SecureVaultPlugin.legacyMediaThumbnailId(
                Uri.parse("content://media/external/images/media/27"), true));
        assertEquals(-1L, SecureVaultPlugin.legacyMediaThumbnailId(
                Uri.parse("content://media/external_primary/video/media/27"), true));
    }

    @Test public void choosesSpecificAndroidMimeForHomogeneousAlbums() {
        assertEquals("image/*", MediaSharePolicy.chooserMime("image/*"));
        assertEquals("video/*", MediaSharePolicy.chooserMime("video/*"));
        assertEquals("*/*", MediaSharePolicy.chooserMime("*/*"));
        assertEquals("*/*", MediaSharePolicy.chooserMime("text/plain"));
        assertEquals("*/*", MediaSharePolicy.chooserMime(null));
    }
}

