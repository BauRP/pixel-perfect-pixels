package app.lovable.privacygallery;

import android.util.Base64;
import android.util.Base64InputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.FileInputStream;
import java.security.DigestInputStream;
import java.security.MessageDigest;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;

/**
 * Stream decoded photos/videos in 64KiB chunks. The incoming Capacitor
 * argument is already one Java String: do not allocate an additional giant
 * ASCII base64 array or a fully decoded media byte[] on Android.
 */
final class PublicMediaStreams {
    private PublicMediaStreams() {}

    static InputStream fromBase64(String value) {
        if (value == null) throw new IllegalArgumentException("Missing media");
        final int marker = value.indexOf("base64,");
        final int start = marker < 0 ? 0 : marker + 7;
        InputStream ascii = new InputStream() {
            private int index = start;

            @Override public int read() throws IOException {
                if (index >= value.length()) return -1;
                char ch = value.charAt(index++);
                if (ch > 127) throw new IOException("Invalid encoded media");
                return ch;
            }

            @Override public int read(byte[] dst, int off, int len) throws IOException {
                if (dst == null) throw new NullPointerException();
                if (off < 0 || len < 0 || off > dst.length - len)
                    throw new IndexOutOfBoundsException();
                if (len == 0) return 0;
                if (index >= value.length()) return -1;
                int count = Math.min(len, value.length() - index);
                for (int n = 0; n < count; n++) {
                    char ch = value.charAt(index + n);
                    if (ch > 127) throw new IOException("Invalid encoded media");
                    dst[off + n] = (byte) ch;
                }
                index += count;
                return count;
            }
        };
        return new Base64InputStream(ascii, Base64.DEFAULT);
    }

    static void copy(InputStream input, OutputStream output) throws IOException {
        copyVerified(input, output, -1L);
    }

    /** Verify the exact decoded length before the caller publishes a file.
     * -1 is reserved for older non-destructive export callers. */
    static long copyVerified(InputStream input, OutputStream output, long expectedBytes) throws IOException {
        byte[] chunk = new byte[64 * 1024];
        long count = 0;
        int n;
        while ((n = input.read(chunk)) != -1) {
            if (n == 0) throw new IOException("Media stream stalled");
            if (expectedBytes >= 0 && n > expectedBytes - count)
                throw new IOException("Decoded media exceeds expected length");
            output.write(chunk, 0, n);
            count += n;
        }
        if (expectedBytes >= 0 && count != expectedBytes)
            throw new IOException("Incomplete decoded media");
        return count;
    }

    /**
     * Android 7–9: write to a hidden temporary file, fsync, then atomically
     * rename to a freshly reserved unique filename. Never overwrite existing
     * user media. Before publication remove failed temporary/reserved files;
     * after rename retain the possible public copy on uncertain verification.
     */
    static File writeLegacy(File dir, String name, InputStream media) throws IOException {
        return writeLegacy(dir, name, media, -1L);
    }

    static File writeLegacy(File dir, String name, InputStream media, long expectedBytes) throws IOException {
        if (!dir.isDirectory() && !dir.mkdirs())
            throw new IOException("Media directory unavailable");
        String safeName = PublicMediaWritePolicy.fileName(name);
        File reserved = null;
        for (int suffix = 0; suffix < 10000; suffix++) {
            File candidate = new File(dir,
                    suffix == 0 ? safeName : suffix + "_" + safeName);
            if (candidate.createNewFile()) {
                reserved = candidate;
                break;
            }
        }
        if (reserved == null) throw new IOException("No available media filename");
        File staged = null;
        boolean committed = false;
        try {
            staged = File.createTempFile(".nova-incomplete-", ".tmp", dir);
            MessageDigest digest = expectedBytes > 0 ? MediaContentVerification.sha256() : null;
            InputStream source = digest == null ? media : new DigestInputStream(media, digest);
            try (FileOutputStream out = new FileOutputStream(staged)) {
                copyVerified(source, out, expectedBytes);
                out.getFD().sync();
            }
            byte[] expectedDigest = digest == null ? null : digest.digest();
            if (expectedDigest != null) {
                try (InputStream stored = new FileInputStream(staged)) {
                    MediaContentVerification.requireMatch(stored, expectedBytes, expectedDigest);
                }
            }
            if (!staged.renameTo(reserved)) throw new IOException("Media rename failed");
            // Rename has published the file. Do not remove a possibly valid
            // public copy on an uncertain readback, and do not acknowledge
            // restoration until the actual final destination is verified.
            committed = true;
            if (expectedDigest != null) {
                try (InputStream published = new FileInputStream(reserved)) {
                    MediaContentVerification.requireMatch(published, expectedBytes, expectedDigest);
                }
            }
            return reserved;
        } finally {
            if (staged != null && staged.exists()) staged.delete();
            if (!committed) reserved.delete();
        }
    }
}
