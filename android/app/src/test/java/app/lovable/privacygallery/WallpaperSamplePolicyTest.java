package app.lovable.privacygallery;
import org.junit.Test;
import static org.junit.Assert.assertEquals;

public class WallpaperSamplePolicyTest {
    @Test public void keepsSmallImagesAndBoundsHugeImages() {
        assertEquals(1, WallpaperSamplePolicy.sampleSize(2560, 1440));
        assertEquals(2, WallpaperSamplePolicy.sampleSize(2561, 1440));
        assertEquals(4, WallpaperSamplePolicy.sampleSize(10000, 7500));
        assertEquals(4, WallpaperSamplePolicy.sampleSize(7500, 10000));
        assertEquals(1048576, WallpaperSamplePolicy.sampleSize(Integer.MAX_VALUE, 1));
    }
    @Test public void rejectsUnknownOrInvalidImageBounds() {
        assertEquals(0, WallpaperSamplePolicy.sampleSize(-1, 100));
        assertEquals(0, WallpaperSamplePolicy.sampleSize(100, 0));
    }
}
