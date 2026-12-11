package app.lovable.privacygallery;

import android.util.Base64;
import java.io.InputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import static org.junit.Assert.*;

/** Disposable deterministic test data. The original i*multiplier byte
 * sequence repeats every 256 bytes. Encode a 768-byte period once (also
 * divisible by three), then fill the final ASCII transport buffer directly.
 * No multi-megabyte source array, encoder scratch array, concatenated data
 * URI or decoded in-memory duplicate; still verify every original byte. */
final class LargeMediaTestPattern {
    private LargeMediaTestPattern() {}

    static String encoded(int length, int multiplier, String prefix) {
        byte[] period = new byte[768];
        for (int i = 0; i < period.length; i++) period[i] = (byte) (i * multiplier);
        byte[] block = Base64.encode(period, Base64.NO_WRAP);
        byte[] head = prefix.getBytes(StandardCharsets.US_ASCII);
        byte[] ascii = new byte[head.length + ((length + 2) / 3) * 4];
        System.arraycopy(head, 0, ascii, 0, head.length);
        int whole = length / period.length;
        for (int i = 0; i < whole; i++)
            System.arraycopy(block, 0, ascii, head.length + i * block.length, block.length);
        int remainder = length % period.length;
        if (remainder != 0) {
            byte[] tail = Base64.encode(period, 0, remainder, Base64.NO_WRAP);
            System.arraycopy(tail, 0, ascii, head.length + whole * block.length, tail.length);
        }
        return new String(ascii, StandardCharsets.US_ASCII);
    }

    static void verify(InputStream input, int expectedLength, int multiplier) throws IOException {
        byte[] chunk = new byte[64 * 1024];
        int offset = 0;
        int count;
        while ((count = input.read(chunk)) != -1) {
            assertTrue("Test stream stalled", count > 0);
            assertTrue("Unexpected extra decoded bytes", count <= expectedLength - offset);
            for (int i = 0; i < count; i++)
                if (chunk[i] != (byte) ((offset + i) * multiplier))
                    fail("Decoded media mismatch at byte " + (offset + i));
            offset += count;
        }
        assertEquals(expectedLength, offset);
    }
}
