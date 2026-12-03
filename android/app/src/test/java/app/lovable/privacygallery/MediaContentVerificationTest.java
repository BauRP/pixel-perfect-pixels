package app.lovable.privacygallery;

import org.junit.Test;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import static org.junit.Assert.*;

public class MediaContentVerificationTest {
    @Test public void verifiesLargeContentWithoutRequiringAnotherFullBuffer() throws Exception {
        byte[] bytes = new byte[140000];
        for (int i = 0; i < bytes.length; i++) bytes[i] = (byte)(i * 17);
        MediaContentVerification.requireMatch(new ByteArrayInputStream(bytes), bytes.length,
                MediaContentVerification.sha256().digest(bytes));
    }

    @Test public void rejectsTruncatedExtraOrSameLengthCorruptContent() throws Exception {
        byte[] original = {1, 2, 3};
        byte[] digest = MediaContentVerification.sha256().digest(original);
        for (byte[] data : new byte[][] {{1, 2}, {1, 2, 3, 4}, {1, 2, 4}, {}}) {
            try {
                MediaContentVerification.requireMatch(new ByteArrayInputStream(data), 3, digest);
                fail("Corrupt restore accepted");
            } catch (IOException expected) { }
        }
    }

    @Test public void validPendingBytesDoNotProvePublishedBytesAreIntact() throws Exception {
        byte[] original = {1, 2, 3};
        byte[] expectedDigest = MediaContentVerification.sha256().digest(original);
        MediaContentVerification.requireMatch(new ByteArrayInputStream(original), 3, expectedDigest);
        try {
            MediaContentVerification.requireMatch(new ByteArrayInputStream(new byte[]{1, 2, 4}),
                    3, expectedDigest);
            fail("Changed published content accepted");
        } catch (IOException expected) { }
        MediaContentVerification.requireMatch(new ByteArrayInputStream(original), 3, expectedDigest);
    }

    @Test public void rejectsUnavailableOrStalledReadback() throws Exception {
        byte[] digest = MediaContentVerification.sha256().digest(new byte[] {1});
        InputStream stalled = new InputStream() {
            @Override public int read() { return 0; }
            @Override public int read(byte[] b, int off, int len) { return 0; }
        };
        for (InputStream source : new InputStream[] {null, stalled}) {
            try {
                MediaContentVerification.requireMatch(source, 1, digest);
                fail("Unavailable restore accepted");
            } catch (IOException expected) { }
        }
    }
}
