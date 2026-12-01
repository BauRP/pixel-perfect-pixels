package app.lovable.privacygallery;

import android.net.Uri;
import java.util.List;

/** A share-album intent may reference public MediaStore photo/video rows only. */
final class MediaSharePolicy {
    private MediaSharePolicy() {}

    static boolean isPublicMediaUri(Uri uri) {
        return PublicMediaDeletionPolicy.isPublicMediaUri(uri)
                && uri.getPathSegments().size() == 4;
    }

    /** Use the actual validated media collection, not a caller MIME hint. */
    static String chooserMimeForUris(List<Uri> uris) {
        if (uris.isEmpty()) return "*/*";
        String collection = null;
        for (Uri uri : uris) {
            if (!isPublicMediaUri(uri)) throw new IllegalArgumentException("Invalid media URI");
            String next = uri.getPathSegments().get(1);
            if (collection == null) collection = next;
            else if (!collection.equals(next)) return "*/*";
        }
        return "images".equals(collection) ? "image/*" : "video/*";
    }

    /** Derive a single public share's MIME from the actual provider, using
     * the validated collection as the fallback for missing/generic metadata. */
    static String chooserMimeForSingle(Uri uri, String reported) {
        String family = chooserMimeForUris(java.util.Collections.singletonList(uri));
        String mime = reported == null ? "" : reported.trim().toLowerCase(java.util.Locale.ROOT);
        String prefix = family.substring(0, family.length() - 1);
        if (mime.startsWith(prefix) && mime.matches("[a-z]+/[a-z0-9][a-z0-9.+_-]*"))
            return mime;
        return family;
    }

    /** Android intent filters need a specific media family when possible. */
    static String chooserMime(String requested) {
        if ("image/*".equals(requested) || "video/*".equals(requested))
            return requested;
        return "*/*";
    }
}
