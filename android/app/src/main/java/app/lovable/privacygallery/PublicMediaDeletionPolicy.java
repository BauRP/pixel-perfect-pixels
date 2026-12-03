package app.lovable.privacygallery;

import android.net.Uri;
import android.os.Environment;
import android.provider.MediaStore;
import java.io.File;
import java.io.IOException;
import java.util.List;
import java.util.regex.Pattern;

/** Only a public MediaStore image/video/file row or a legacy public file may
 * be passed to deleteOriginals. Never delete an arbitrary content provider,
 * app-private location, or traversal path returned by a malformed bridge. */
final class PublicMediaDeletionPolicy {
    private PublicMediaDeletionPolicy() {}
    // Match the same canonical external URI contract used by JS. Encoded
    // separators, leading zero IDs, malformed volumes and extra slashes
    // must not be interpreted as a different provider row.
    private static final Pattern PUBLIC_ROW = Pattern.compile(
            "content://media/external(?:_[A-Za-z0-9_-]+)?/(?:file|(?:images|video)/media)/[1-9][0-9]*");

    static boolean isPublicMediaUri(Uri uri) {
        return uri != null && PUBLIC_ROW.matcher(uri.toString()).matches();
    }

    /** Reject typed and Files aliases of one row before any delete starts.
     * Different external volumes retain distinct row identities. */
    static boolean hasDistinctPublicRows(List<String> paths) {
        java.util.HashSet<String> rows = new java.util.HashSet<>();
        for (String path : paths) {
            Uri uri = path == null ? null : Uri.parse(path);
            String key = resolvedTargetKey(uri, null);
            if (key != null && !rows.add(key)) return false;
        }
        return true;
    }

    /** Compare the resolved provider row or canonical legacy file, not
     * the input spelling. A legacy path may resolve to a URI already in the
     * same selection. Reject that alias before any destructive operation. */
    static String resolvedTargetKey(Uri uri, String legacyPath) {
        if (uri != null) {
            if (!isPublicMediaUri(uri)) return null;
            List<String> segments = uri.getPathSegments();
            return "row:" + segments.get(0) + "/" + segments.get(segments.size() - 1);
        }
        if (!isUnindexedMediaFile(legacyPath)) return null;
        try {
            return "file:" + new File(legacyPath).getCanonicalPath();
        } catch (IOException | SecurityException ignored) {
            return null;
        }
    }

    /** Resolve typed input through the underlying Files row, preserving volume. */
    static Uri filesMediaUri(Uri uri) {
        if (!isPublicMediaUri(uri)) return null;
        List<String> s = uri.getPathSegments();
        return new Uri.Builder().scheme("content").authority("media")
                .appendPath(s.get(0)).appendPath("file")
                .appendPath(s.get(s.size() - 1)).build();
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
            String relative = file.substring(root.length() + 1).toLowerCase(java.util.Locale.ROOT);
            if (relative.equals("android/data") || relative.startsWith("android/data/") ||
                    relative.equals("android/obb") || relative.startsWith("android/obb/") ||
                    relative.equals("android/media") || relative.startsWith("android/media/")) return false;
            return true;
        } catch (IOException ignored) {
            return false;
        }
    }
}
