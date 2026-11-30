package app.lovable.privacygallery;

import android.net.Uri;
import android.os.Environment;
import android.provider.MediaStore;
import java.io.File;
import java.io.IOException;
import java.util.List;

/** Only a public MediaStore image/video/file row or a legacy public file may
 * be passed to deleteOriginals. Never delete an arbitrary content provider,
 * app-private location, or traversal path returned by a malformed bridge. */
final class PublicMediaDeletionPolicy {
    private PublicMediaDeletionPolicy() {}

    static boolean isPublicMediaUri(Uri uri) {
        if (uri == null || !"content".equals(uri.getScheme()) ||
                !"media".equals(uri.getAuthority()) ||
                uri.getQuery() != null || uri.getFragment() != null) return false;
        List<String> s = uri.getPathSegments();
        if (s.size() != 3 && s.size() != 4) return false;
        if (!("external".equals(s.get(0)) ||
                s.get(0).startsWith("external_"))) return false;
        if (s.size() == 3 && !"file".equals(s.get(1))) return false;
        if (s.size() == 4 &&
                (!(("images".equals(s.get(1)) || "video".equals(s.get(1)))) ||
                !"media".equals(s.get(2)))) return false;
        String id = s.get(s.size() - 1);
        if (id.isEmpty() || "0".equals(id)) return false;
        for (int i = 0; i < id.length(); i++)
            if (id.charAt(i) < '0' || id.charAt(i) > '9') return false;
        return true;
    }

    /** MediaStore.Files addresses are used by the scanner. Resolve the
     * provider's actual media type before requesting Android's consent.
     * Never convert a document or unknown type into a photo/video URI. */
    static Uri typedMediaUri(Uri uri, int mediaType) {
        if (!isPublicMediaUri(uri)) return null;
        List<String> s = uri.getPathSegments();
        String collection = mediaType == MediaStore.Files.FileColumns.MEDIA_TYPE_IMAGE
                ? "images" : mediaType == MediaStore.Files.FileColumns.MEDIA_TYPE_VIDEO
                ? "video" : null;
        if (collection == null) return null;
        if (s.size() == 4) return collection.equals(s.get(1)) ? uri : null;
        return new Uri.Builder().scheme("content").authority("media")
                .appendPath(s.get(0)).appendPath(collection).appendPath("media")
                .appendPath(s.get(2)).build();
    }

    // Do not turn a missing MediaStore row into arbitrary filesystem deletion.
    static boolean isUnindexedMediaFile(String path) {
        if (!isPublicLegacyFile(path)) return false;
        try {
            String name = new File(path).getCanonicalFile().getName()
                    .toLowerCase(java.util.Locale.ROOT);
            return name.matches(".+\\.(jpe?g|png|gif|webp|heic|heif|avif|bmp|mp4|mov|m4v|webm|mkv|3gp|avi)");
        } catch (IOException ignored) {
            return false;
        }
    }

    static boolean isPublicLegacyFile(String path) {
        if (path == null || !path.startsWith("/") || path.indexOf('\0') >= 0)
            return false;
        try {
            String root = Environment.getExternalStorageDirectory().getCanonicalPath();
            String file = new File(path).getCanonicalPath();
            if (!file.startsWith(root + "/")) return false;
            String relative = file.substring(root.length() + 1);
            if (relative.startsWith("Android/data/") ||
                    relative.startsWith("Android/obb/") ||
                    relative.startsWith("Android/media/")) return false;
            return true;
        } catch (IOException ignored) {
            return false;
        }
    }
}
