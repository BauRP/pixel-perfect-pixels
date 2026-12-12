package app.lovable.privacygallery;

import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.Rect;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import org.junit.Test;
import org.junit.runner.RunWith;
import static org.junit.Assert.*;

/** Real Android bitmap and policy tests need no Activity, WebView, media
 * permission or ad SDK. Keep their exact assertions without starting and
 * tearing down an unrelated live gallery for every bitmap. */
@RunWith(AndroidJUnit4.class)
public class AndroidCompositorPolicyTest {
    @Test
    public void rendererHealthObserverOnlyTargetsProblematicEmulators() {
        for (int sdk : new int[]{29, 30, 31, 33}) {
            assertTrue(BootRecoveryPolicy.observeLegacyRendererOnEmulator(sdk, true));
            assertFalse(BootRecoveryPolicy.observeLegacyRendererOnEmulator(sdk, false));
        }
        for (int sdk : new int[]{24, 25, 26, 27, 28, 32, 34, 35, 36, 37}) {
            assertFalse(BootRecoveryPolicy.observeLegacyRendererOnEmulator(sdk, true));
        }
        assertFalse(BootRecoveryPolicy.observeLegacyRendererOnEmulator(29, false));
        assertFalse(BootRecoveryPolicy.observeLegacyRendererOnEmulator(33, false));
    }

    @Test
    public void softwareFallbackIsOnlyForUnresponsiveLocalStartup() {
        assertTrue(BootRecoveryPolicy.trySoftwareFallback(100, false, false, true));
        assertFalse(BootRecoveryPolicy.trySoftwareFallback(100, false, false, false));
        assertTrue(BootRecoveryPolicy.trySoftwareFallback(90, false, false, true));
        assertFalse(BootRecoveryPolicy.trySoftwareFallback(89, false, false, true));
        // A diagnostic-only React snapshot must NOT suppress a recovery.
        // The caller passes true only for validated three-tab geometry.
        assertFalse(BootRecoveryPolicy.trySoftwareFallback(100, true, false, true));
        assertFalse(BootRecoveryPolicy.trySoftwareFallback(100, false, true, true));
    }

    @Test
    public void compositorProbeRejectsSolidBlackAndWhiteWindows() {
        Bitmap bitmap = Bitmap.createBitmap(320, 600, Bitmap.Config.ARGB_8888);
        try {
            bitmap.eraseColor(Color.BLACK);
            assertFalse(RenderedSurfaceProbe.hasUiContrast(bitmap));
            bitmap.eraseColor(Color.WHITE);
            assertFalse(RenderedSurfaceProbe.hasUiContrast(bitmap));
            // OS-level controls alone are not proof of rendered gallery UI.
            Paint p = new Paint();
            p.setColor(Color.BLACK);
            Canvas c = new Canvas(bitmap);
            c.drawRect(0, 580, 320, 600, p);
            assertFalse(RenderedSurfaceProbe.hasUiContrast(bitmap));
        } finally {
            bitmap.recycle();
        }
    }

    @Test
    public void compositorProbeExcludesActualLargeSystemBarsAndSideCutouts() {
        Bitmap bitmap = Bitmap.createBitmap(360, 180, Bitmap.Config.ARGB_8888);
        try {
            bitmap.eraseColor(Color.BLACK);
            Canvas canvas = new Canvas(bitmap);
            Paint p = new Paint();
            p.setColor(Color.WHITE);
            // 720x360 physical window downscaled by half: system caption
            // occupies 36 pixels and side navigation occupies 48 pixels.
            canvas.drawRect(0, 0, 360, 36, p);
            canvas.drawRect(312, 0, 360, 180, p);
            android.graphics.Rect bounds = RenderedSurfaceProbe.gallerySampleBounds(
                    360, 180, 720, 360, 0, 72, 96, 0);
            assertNotNull(bounds);
            assertEquals(36, bounds.top);
            assertEquals(312, bounds.right);
            assertFalse(RenderedSurfaceProbe.hasUiContrast(bitmap, bounds));
            canvas.drawRect(40, 55, 250, 75, p);
            assertTrue(RenderedSurfaceProbe.hasUiContrast(bitmap, bounds));
            assertNull(RenderedSurfaceProbe.gallerySampleBounds(
                    360, 180, 720, 360, 0, 310, 0, 0));
        } finally {
            bitmap.recycle();
        }
    }

    @Test
    public void compositorProbeAcceptsDarkAndLightGalleryControls() {
        Bitmap bitmap = Bitmap.createBitmap(320, 600, Bitmap.Config.ARGB_8888);
        try {
            Canvas c = new Canvas(bitmap);
            Paint p = new Paint();
            bitmap.eraseColor(Color.rgb(14, 15, 20));
            p.setColor(Color.WHITE);
            c.drawRect(30, 60, 290, 88, p);
            c.drawRect(40, 500, 270, 530, p);
            assertTrue(RenderedSurfaceProbe.hasUiContrast(bitmap));
            bitmap.eraseColor(Color.WHITE);
            p.setColor(Color.BLACK);
            c.drawRect(30, 60, 290, 88, p);
            c.drawRect(40, 500, 270, 530, p);
            assertTrue(RenderedSurfaceProbe.hasUiContrast(bitmap));
        } finally {
            bitmap.recycle();
        }
    }

    @Test
    public void startingTextAloneCannotConfirmGalleryTabs() {
        Bitmap bitmap = Bitmap.createBitmap(360, 640, Bitmap.Config.ARGB_8888);
        try {
            Rect bounds = RenderedSurfaceProbe.navigationSampleBounds(360, 640, 1080, 1920,
                    new Rect(0, 0, 1080, 1920), 412, 732,
                    12, 400, 631, 680, 0, 63, 0, 126);
            assertNotNull(bounds);
            Canvas canvas = new Canvas(bitmap);
            Paint paint = new Paint();
            bitmap.eraseColor(Color.rgb(16, 17, 22));
            paint.setColor(Color.WHITE);
            canvas.drawRect(20, 50, 195, 64, paint);
            assertTrue(RenderedSurfaceProbe.hasUiContrast(bitmap));
            assertFalse(RenderedSurfaceProbe.hasNavigationContrast(bitmap, bounds));
            for (int x : new int[]{60, 180, 300})
                canvas.drawRect(x - 9, bounds.top + 3, x + 9, bounds.bottom - 3, paint);
            assertTrue(RenderedSurfaceProbe.hasNavigationContrast(bitmap, bounds));
            bitmap.eraseColor(Color.WHITE);
            paint.setColor(Color.rgb(80, 85, 90));
            for (int x : new int[]{60, 180, 300})
                canvas.drawRect(x - 9, bounds.top + 3, x + 9, bounds.bottom - 3, paint);
            assertTrue(RenderedSurfaceProbe.hasNavigationContrast(bitmap, bounds));
            assertFalse(RenderedSurfaceProbe.hasNavigationContrast(bitmap, null));
        } finally { bitmap.recycle(); }
    }

}
