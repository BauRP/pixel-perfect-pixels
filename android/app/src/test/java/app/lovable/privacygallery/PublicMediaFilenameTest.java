package app.lovable.privacygallery;

import java.nio.charset.StandardCharsets;
import org.junit.Test;
import static org.junit.Assert.*;

public class PublicMediaFilenameTest {
    @Test public void longUnicodeFilenameFitsFilesystemAndKeepsExtension() {
        StringBuilder original = new StringBuilder();
        for (int i = 0; i < 100; i++) original.append("📷照片");
        original.append(".jpeg");
        String safe = PublicMediaWritePolicy.fileName(original.toString());
        assertTrue(safe.endsWith(".jpeg"));
        assertTrue(safe.getBytes(StandardCharsets.UTF_8).length <= 240);
        assertTrue(("9999_" + safe).getBytes(StandardCharsets.UTF_8).length <= 255);
        assertEquals(safe, PublicMediaWritePolicy.fileName(safe));
        assertEquals(safe, new String(safe.getBytes(StandardCharsets.UTF_8), StandardCharsets.UTF_8));
    }

    @Test public void retainsOrdinaryNamesAndLongAsciiExtensions() {
        assertEquals("семья📷.jpg", PublicMediaWritePolicy.fileName("семья📷.jpg"));
        StringBuilder original = new StringBuilder();
        for (int i = 0; i < 300; i++) original.append('x');
        String safe = PublicMediaWritePolicy.fileName(original + ".mp4");
        assertEquals(200, safe.length());
        assertTrue(safe.endsWith(".mp4"));
    }
}
