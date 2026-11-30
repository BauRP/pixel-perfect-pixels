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

    /** Android intent filters need a specific media family when possible. */
    static String chooserMime(String requested) {
        if ("image/*".equals(requested) || "video/*".equals(requested))
            return requested;
        return "*/*";
    }
}
