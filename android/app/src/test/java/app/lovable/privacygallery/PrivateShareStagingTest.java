package app.lovable.privacygallery;

import org.junit.Test;
import org.junit.Rule;
import org.junit.rules.TemporaryFolder;
import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.nio.file.Files;
import static org.junit.Assert.*;

public class PrivateShareStagingTest {
    @Rule public TemporaryFolder temp = new TemporaryFolder();

    @Test public void verifiesLargeLegacyCopyAndKeepsSameNamesIndependent() throws Exception {
        byte[] media = new byte[140000];
        for (int i = 0; i < media.length; i++) media[i] = (byte)(i * 17);
        File source = temp.newFile("photo.jpg");
        try (FileOutputStream out = new FileOutputStream(source)) { out.write(media); }
        File a = PrivateShareStaging.stageFile(temp.getRoot(), "photo.jpg", source);
        File b = PrivateShareStaging.stageFile(temp.getRoot(), "photo.jpg", source);
        assertFalse(a.equals(b));
        assertArrayEquals(media, Files.readAllBytes(a.toPath()));
        assertArrayEquals(media, Files.readAllBytes(b.toPath()));
        PrivateShareStaging.discard(a);
        assertFalse(a.exists());
        assertTrue(b.isFile());
        assertTrue(source.isFile());
    }

    @Test public void refusesEmptyTruncatedOrOversizedStagedMediaAndCleansOnlyFailedCopy() throws Exception {
        File good = PrivateShareStaging.stage(temp.getRoot(), "good.jpg",
                new ByteArrayInputStream(new byte[] {1,2,3}), 3L);
        for (byte[] broken : new byte[][] {{}, {1,2}, {1,2,3,4}}) {
            try {
                PrivateShareStaging.stage(temp.getRoot(), "bad.jpg",
                        new ByteArrayInputStream(broken), 3L);
                fail("Incomplete share accepted");
            } catch (IOException expected) { }
        }
        try {
            PrivateShareStaging.stage(temp.getRoot(), "empty.jpg",
                    new ByteArrayInputStream(new byte[0]), -1L);
            fail("Empty share accepted");
        } catch (IOException expected) { }
        File[] entries = new File(temp.getRoot(), "shared").listFiles();
        assertNotNull(entries);
        assertEquals(1, entries.length);
        assertTrue(good.isFile());
    }
}
