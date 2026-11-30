package app.lovable.privacygallery;

import java.io.IOException;
import java.io.InputStream;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;

/** Compare the restored bytes, not merely the claimed file size.
 * No digest or user media is logged or persisted. */
final class MediaContentVerification {
    private MediaContentVerification() {}

    static MessageDigest sha256() {
        try {
            return MessageDigest.getInstance("SHA-256");
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException("SHA-256 unavailable", e);
        }
    }

    static void requireMatch(InputStream stored, long expectedBytes, byte[] expectedDigest)
            throws IOException {
        if (stored == null || expectedBytes <= 0 || expectedDigest == null)
            throw new IOException("Restored content unavailable");
        MessageDigest actual = sha256();
        byte[] buffer = new byte[64 * 1024];
        long total = 0;
        int count;
        while ((count = stored.read(buffer)) != -1) {
            if (count == 0) throw new IOException("Restored content read stalled");
            if (count > expectedBytes - total) throw new IOException("Restored content length mismatch");
            actual.update(buffer, 0, count);
            total += count;
        }
        if (total != expectedBytes || !MessageDigest.isEqual(expectedDigest, actual.digest()))
            throw new IOException("Restored content verification failed");
    }
}
