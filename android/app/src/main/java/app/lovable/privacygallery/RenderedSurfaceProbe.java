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
