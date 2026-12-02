package app.lovable.privacygallery;

import java.io.File;
import java.io.IOException;

/**
 * Validation for restoring encrypted photos into public media storage.
 * No Android dependencies: invalid relative paths cannot escape the
 * intended storage root on Android 7–9 or poison MediaStore on Android 10+.
 */
final class PublicMediaWritePolicy {
    private PublicMediaWritePolicy() {}

    static String fileName(String value) {
        if (value == null) return "restored_media";
        String cleaned = value.replaceAll("[\\\\/:*?\"<>|\\p{Cntrl}]", "_").trim();
        // A relative parent-directory prefix in corrupted metadata is not a
        // filename. Strip it before publishing, rather than creating a
        // hidden-looking ".._" entry in the user's public photo directory.
        while (cleaned.startsWith(".._")) cleaned = cleaned.substring(3);
        if (cleaned.length() == 0 || ".".equals(cleaned) || "..".equals(cleaned))
            return "restored_media";
        return cleaned.length() <= 200 ? cleaned : cleaned.substring(0, 200);
    }

    static boolean isMediaMime(String mime) {
        return mime != null && mime.matches("(?:image|video)/[a-z0-9][a-z0-9.+-]*");
    }

    static String relativeDirectory(String value, String mime) {
        String fallback = mime != null && mime.startsWith("video/") ? "Movies" : "Pictures";
        if (value == null || value.trim().length() == 0) return fallback;
        String path = value.trim();
        if (path.startsWith("/") || path.indexOf('\\') >= 0 ||
                path.indexOf(':') >= 0 || path.length() > 512)
            throw new IllegalArgumentException("Unsafe media directory");
        // Existing MediaStore relative paths often end with "/" — preserve
        // their original album names but prohibit any interior empty segment.
        while (path.endsWith("/")) path = path.substring(0, path.length() - 1);
        if (path.length() == 0) throw new IllegalArgumentException("Unsafe media directory");
        for (String part : path.split("/", -1)) {
            if (part.length() == 0 || part.trim().length() == 0 ||
                    ".".equals(part) || "..".equals(part))
                throw new IllegalArgumentException("Unsafe media directory");
            for (int i = 0; i < part.length(); i++)
                if (Character.isISOControl(part.charAt(i)))
                    throw new IllegalArgumentException("Unsafe media directory");
        }
        requirePublicDirectory(path);
        return path;
    }

    private static void requirePublicDirectory(String path) {
        String[] parts = path.split("/");
        for (int i = 0; i + 1 < parts.length; i++) {
            if ("Android".equalsIgnoreCase(parts[i]) &&
                    ("data".equalsIgnoreCase(parts[i+1]) ||
                     "obb".equalsIgnoreCase(parts[i+1])))
                throw new IllegalArgumentException("Private media directory");
        }
    }

    /** Validate the resolved legacy directory before creating any file. */
    static File legacyPublicDirectory(File root, String relative) throws IOException {
        File canonicalRoot = root.getCanonicalFile();
        File directory = new File(canonicalRoot, relative).getCanonicalFile();
        String prefix = canonicalRoot.getPath() + File.separator;
        if (!directory.getPath().startsWith(prefix))
            throw new IOException("Restore directory outside public storage");
        requirePublicDirectory(directory.getPath().substring(prefix.length()));
        return directory;
    }
}
