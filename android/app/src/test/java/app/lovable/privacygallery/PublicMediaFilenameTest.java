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

    @Test public void rejectsLegacyAlbumRedirectBeforeWriting() throws Exception {
        java.nio.file.Path root = java.nio.file.Files.createTempDirectory("nova-restore-album");
        java.nio.file.Path other = java.nio.file.Files.createDirectory(root.resolve("Other"));
        java.nio.file.Path alias = root.resolve("Camera");
        try {
            java.nio.file.Files.createSymbolicLink(alias, other);
            assertEquals(other.toFile().getCanonicalFile(),
                    PublicMediaWritePolicy.legacyPublicDirectory(root.toFile(), "Other"));
            try {
                PublicMediaWritePolicy.legacyPublicDirectory(root.toFile(), "Camera");
                fail("Redirected album accepted");
            } catch (java.io.IOException expected) { }
        } finally {
            java.nio.file.Files.deleteIfExists(alias);
            java.nio.file.Files.deleteIfExists(other);
            java.nio.file.Files.deleteIfExists(root);
        }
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
