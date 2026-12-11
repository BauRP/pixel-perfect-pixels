package app.lovable.privacygallery;

import android.graphics.Bitmap;
import android.graphics.Rect;

/**
 * Conservative in-memory paint check. Merely having a successful WebView JS
 * callback is not proof that Android has displayed gallery controls.
 * Sample the central display, excluding OS status and navigation controls.
 */
public final class RenderedSurfaceProbe {
    private RenderedSurfaceProbe() {}

    /**
     * Translate actual physical system-bar insets into the downscaled copy.
     * Keep the existing conservative crop as a minimum exclusion. Returning
     * null means the sample is unusable, NOT evidence of a uniform gallery.
     */
    public static Rect gallerySampleBounds(int width, int height,
            int sourceWidth, int sourceHeight, int left, int top, int right, int bottom) {
        if (width < 100 || height < 100 || sourceWidth < 100 || sourceHeight < 100
                || left < 0 || top < 0 || right < 0 || bottom < 0
                || (long) left + right >= sourceWidth || (long) top + bottom >= sourceHeight) return null;
        int x0 = Math.max(width / 20, (int) Math.ceil((double) left * width / sourceWidth));
        int x1 = Math.min(width - width / 20, width - (int) Math.ceil((double) right * width / sourceWidth));
        int y0 = Math.max(height / 20, (int) Math.ceil((double) top * height / sourceHeight));
        int y1 = Math.min(height * 87 / 100, height - (int) Math.ceil((double) bottom * height / sourceHeight));
        return x1 - x0 >= 64 && y1 - y0 >= 64 ? new Rect(x0, y0, x1, y1) : null;
    }

    /** Map measured CSS tab geometry to the actual sampled WebView window.
     * Exclude the OS bars; missing bounds are inconclusive, not blank. */
    public static Rect navigationSampleBounds(int width, int height,
            int sourceWidth, int sourceHeight, Rect webWindow,
            double viewportWidth, double viewportHeight,
            double linkLeft, double linkRight, double navTop, double navInnerBottom,
            int safeLeft, int safeTop, int safeRight, int safeBottom) {
        if (width < 100 || height < 100 || sourceWidth < 100 || sourceHeight < 100
                || webWindow == null || webWindow.width() <= 0 || webWindow.height() <= 0
                || safeLeft < 0 || safeTop < 0 || safeRight < 0 || safeBottom < 0
                || (long) safeLeft + safeRight >= sourceWidth
                || (long) safeTop + safeBottom >= sourceHeight) return null;
        double[] values = {viewportWidth, viewportHeight, linkLeft, linkRight, navTop, navInnerBottom};
        for (double value : values)
            if (Double.isNaN(value) || Double.isInfinite(value)) return null;
        if (viewportWidth < 100 || viewportHeight < 100 || linkLeft < -3
                || linkRight > viewportWidth + 3 || linkRight <= linkLeft
                || navTop < 0 || navInnerBottom > viewportHeight + 3
                || navInnerBottom <= navTop) return null;
        double left = Math.max(safeLeft, webWindow.left + linkLeft * webWindow.width() / viewportWidth);
        double right = Math.min(sourceWidth - safeRight, webWindow.left + linkRight * webWindow.width() / viewportWidth);
        double top = Math.max(safeTop, webWindow.top + navTop * webWindow.height() / viewportHeight);
        double bottom = Math.min(sourceHeight - safeBottom, webWindow.top + navInnerBottom * webWindow.height() / viewportHeight);
        int x0 = Math.max(0, (int) Math.ceil(left * width / sourceWidth));
        int x1 = Math.min(width, (int) Math.floor(right * width / sourceWidth));
        int y0 = Math.max(0, (int) Math.ceil(top * height / sourceHeight));
        int y1 = Math.min(height, (int) Math.floor(bottom * height / sourceHeight));
        return x1 - x0 >= 24 && y1 - y0 >= 12 ? new Rect(x0, y0, x1, y1) : null;
    }

    /** Additional positive evidence; never a reload trigger by itself. */
    public static boolean hasNavigationContrast(Bitmap bitmap, Rect bounds) {
        if (bitmap == null || bitmap.isRecycled() || bounds == null
                || bounds.left < 0 || bounds.top < 0 || bounds.right > bitmap.getWidth()
                || bounds.bottom > bitmap.getHeight() || bounds.width() < 24 || bounds.height() < 12)
            return false;
        int[] histogram = new int[256];
        for (int y = bounds.top; y < bounds.bottom; y += 2)
            for (int x = bounds.left; x < bounds.right; x += 2) {
                int color = bitmap.getPixel(x, y);
                int peak = Math.max((color >>> 16) & 255,
                        Math.max((color >>> 8) & 255, color & 255));
                histogram[peak]++;
            }
        int low = 0, high = 255, count = 0;
        while (low < 255 && (count += histogram[low]) < 5) low++;
        count = 0;
        while (high > 0 && (count += histogram[high]) < 5) high--;
        return high - low >= 40;
    }

    public static boolean hasUiContrast(Bitmap bitmap) {
        if (bitmap == null || bitmap.isRecycled()) return false;
        return hasUiContrast(bitmap, gallerySampleBounds(bitmap.getWidth(), bitmap.getHeight(),
                bitmap.getWidth(), bitmap.getHeight(), 0, 0, 0, 0));
    }

    public static boolean hasUiContrast(Bitmap bitmap, Rect bounds) {
        if (bitmap == null || bitmap.isRecycled() || bounds == null
                || bounds.left < 0 || bounds.top < 0 || bounds.right > bitmap.getWidth()
                || bounds.bottom > bitmap.getHeight() || bounds.width() < 64 || bounds.height() < 64) return false;
        int x0 = bounds.left, x1 = bounds.right;
        int y0 = bounds.top, y1 = bounds.bottom;
        int light = 0, dark = 0, samples = 0;
        for (int y = y0; y < y1; y += 3) {
            for (int x = x0; x < x1; x += 3) {
                int color = bitmap.getPixel(x, y);
                int red = (color >>> 16) & 255;
                int green = (color >>> 8) & 255;
                int blue = color & 255;
                int peak = Math.max(red, Math.max(green, blue));
                if (peak >= 105) light++;
                if (peak <= 50) dark++;
                samples++;
            }
        }
        int minimum = Math.max(18, samples / 4000);
        return light >= minimum && dark >= minimum;
    }
}
