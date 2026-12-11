package app.lovable.privacygallery;

import android.app.Activity;
import android.os.Build;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.Rect;
import android.os.SystemClock;
import android.content.pm.ActivityInfo;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.view.Gravity;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;

import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.test.ext.junit.rules.ActivityScenarioRule;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.rule.GrantPermissionRule;

import org.junit.Rule;
import org.junit.Test;
import org.junit.runner.RunWith;

import static org.junit.Assert.*;

/**
 * Runs in a real Android emulator, not a simulated JavaScript DOM.
 * Does not access or delete user photos and does not need an AdMob network response.
 */
@RunWith(AndroidJUnit4.class)
public class AndroidCompatibilitySmokeTest {
    // Request gallery permissions before the ActivityScenario launches.
    // Otherwise Android 10/13 may display a runtime permission sheet while
    // evaluateJavascript awaits a paused/inactive WebView, causing false
    // CALLBACK_TIMEOUT failures that look like a layout regression.
    @Rule(order = 0)
    public GrantPermissionRule mediaPermissions = Build.VERSION.SDK_INT >= 33
            ? GrantPermissionRule.grant(
                    "android.permission.READ_MEDIA_IMAGES",
                    "android.permission.READ_MEDIA_VIDEO")
            : GrantPermissionRule.grant("android.permission.READ_EXTERNAL_STORAGE");

    @Rule(order = 1)
    public ActivityScenarioRule<MainActivity> scenario =
            new ActivityScenarioRule<>(MainActivity.class);

    private WebView findWebView(View view) {
        if (view instanceof WebView) return (WebView) view;
        if (view instanceof ViewGroup) {
            ViewGroup parent = (ViewGroup) view;
            for (int i = 0; i < parent.getChildCount(); i++) {
                WebView found = findWebView(parent.getChildAt(i));
                if (found != null) return found;
            }
        }
        return null;
    }

    /**
     * A control WebView with no React, router, Capacitor or media access is
     * loaded inside the SAME disposable emulator Activity. If its independent
     * evaluateJavascript callback also stalls, the provider/renderer is not
     * generally responding. If the control works while Nova's gallery fails,
     * investigate the app-side JS/layout path rather than assuming a broken
     * emulator GPU. This test never replaces the actual gallery smoke test.
     */
    @Test
    public void isolatedControlWebViewExecutesSimpleJavaScript() throws Exception {
        final CountDownLatch received = new CountDownLatch(1);
        final AtomicReference<String> response = new AtomicReference<>("");
        final AtomicReference<WebView> controlRef = new AtomicReference<>();
        scenario.getScenario().onActivity(activity -> {
            FrameLayout parent = activity.findViewById(android.R.id.content);
            WebView control = new WebView(activity);
            controlRef.set(control);
            control.getSettings().setJavaScriptEnabled(true);
            control.setWebViewClient(new WebViewClient() {
                @Override public void onPageFinished(WebView view, String url) {
                    view.evaluateJavascript("(function(){return 6*7})()", value -> {
                        response.set(value == null ? "" : value);
                        received.countDown();
                    });
                }
            });
            parent.addView(control, new FrameLayout.LayoutParams(
                    96, 96, Gravity.TOP | Gravity.LEFT));
            control.loadDataWithBaseURL("https://localhost/",
                    "<!doctype html><html><body>Nova control</body></html>",
                    "text/html", "UTF-8", null);
        });
        boolean finished = received.await(12, TimeUnit.SECONDS);
        // Remove the isolated WebView regardless of outcome. No app state,
        // photo, ads, credentials or protected media are accessed here.
        scenario.getScenario().onActivity(activity -> {
            WebView control = controlRef.get();
            if (control != null) {
                control.stopLoading();
                if (control.getParent() instanceof android.view.ViewGroup) {
                    ((android.view.ViewGroup) control.getParent()).removeView(control);
                }
                control.destroy();
            }
        });
        assertTrue("Independent WebView did not respond to basic JS", finished);
        assertEquals("Independent WebView computed unexpected JS result", "42", response.get());
    }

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

    @Test
    public void noFullscreenFlagsCanCoverStatusOrNavigationBars() {
        scenario.getScenario().onActivity(activity -> {
            int flags = activity.getWindow().getAttributes().flags;
            assertEquals("System status bar must remain visible",
                    0, flags & WindowManager.LayoutParams.FLAG_FULLSCREEN);
            assertEquals("Application must not draw outside window boundaries",
                    0, flags & WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS);
            assertNotNull("Native WebView must exist",
                    findWebView(activity.getWindow().getDecorView()));
        });
    }

    @Test
    public void nativeWindowInsetsAreAccessibleAndNonNegative() {
        scenario.getScenario().onActivity(activity -> {
            View decor = activity.getWindow().getDecorView();
            WindowInsetsCompat current = ViewCompat.getRootWindowInsets(decor);
            // Initial insets can be briefly null before first frame; the
            // activity must still have a real attached content window.
            assertNotNull("Android decor view must be attached", decor.getWindowToken());
            if (current == null) return;
            Insets bars = current.getInsets(
                WindowInsetsCompat.Type.statusBars()
                | WindowInsetsCompat.Type.navigationBars()
                | WindowInsetsCompat.Type.displayCutout()
                | WindowInsetsCompat.Type.captionBar());
            assertTrue(bars.top >= 0 && bars.bottom >= 0);
            assertTrue(bars.left >= 0 && bars.right >= 0);
        });
    }

    /**
     * Read actual measured React layout over Capacitor's existing native
     * bridge. This does not rely on evaluateJavascript() callbacks, which can
     * hang on Android 10/13. Missing UI MUST fail, never pass heuristically.
     */
    private com.getcapacitor.JSObject awaitNativeLayout() throws Exception {
        java.util.concurrent.atomic.AtomicReference<com.getcapacitor.JSObject> state =
                new java.util.concurrent.atomic.AtomicReference<>();
        long deadline = SystemClock.elapsedRealtime() + 52_000L;
        while (SystemClock.elapsedRealtime() < deadline) {
            scenario.getScenario().onActivity(activity -> state.set(activity.getLatestUiLayout()));
            com.getcapacitor.JSObject layout = state.get();
            if (layout != null && layout.optBoolean("nativeInsetsReady", false)) return layout;
            SystemClock.sleep(450L);
        }
        fail("Android API " + Build.VERSION.SDK_INT +
                " did not report validated React navigation and native insets: " +
                (state.get() == null ? "NO_REACT_SHELL" : state.get().toString()));
        throw new AssertionError("unreachable");
    }

    /**
     * A genuine native ad failure must never prevent the actual gallery from
     * opening Settings and returning. Only injects a test error on the live
     * in-app NativeAds plugin, never requests a real ad or changes consent.
     */
    @Test
    public void failingNativeAdCannotBlockGalleryNavigation() throws Exception {
        awaitNativeLayout();
        final AtomicReference<Throwable> failure = new AtomicReference<>();
        scenario.getScenario().onActivity(activity -> {
            try {
                Object bridge = activity.getBridge();
                assertNotNull(bridge);
                Object handle = bridge.getClass()
                        .getMethod("getPlugin", String.class).invoke(bridge, "NativeAds");
                assertNotNull("NativeAds bridge must be registered", handle);
                Object plugin = handle.getClass().getMethod("getInstance").invoke(handle);
                assertTrue("Wrong live native ad instance", plugin instanceof NativeAdsPlugin);
                java.lang.reflect.Method report = NativeAdsPlugin.class
                        .getDeclaredMethod("reportAdFailure", int.class, String.class);
                report.setAccessible(true);
                report.invoke(plugin, -1999, "CI_NATIVE_AD_LOAD_FAILURE");
            } catch (Throwable t) { failure.set(t); }
        });
        assertNull("Could not inject native SDK failure", failure.get());
        assertTrue("Gallery DOM disappeared after an ad error",
                webJsTrue("!!document.querySelector('[data-bottom-nav]')&&" +
                        "!!document.querySelector('[data-ad-state]')"));
        assertTrue("Settings nav did not accept tap after native ad error",
                webJsTrue("(function(){var a=document.querySelector(" +
                        "'[data-bottom-nav] a[href*=\\\"/settings\\\"]');" +
                        "if(!a)return false;a.click();return true;})()"));
        long deadline = SystemClock.elapsedRealtime() + 24_000L;
        boolean settingsOpened = false;
        while (SystemClock.elapsedRealtime() < deadline) {
            if (webJsTrue("!!document.querySelector('[data-language-select-trigger]')" +
                    "&&(location.pathname.indexOf('/settings')>=0||" +
                    "location.hash.indexOf('/settings')>=0)")) {
                settingsOpened = true;
                break;
            }
            SystemClock.sleep(300);
        }
        assertTrue("Ad error blocked actual Settings navigation", settingsOpened);
        // The former immediate screenshot preceded the first scheduled
        // native paint sample on AOSP74. Require actual focused Settings
        // pixels after the same bounded paint recovery as the Arabic test.
        long paintDeadline = SystemClock.elapsedRealtime() + 8000L;
        String settingsRoute = "!!document.querySelector('[data-language-select-trigger]')"
                + "&&(location.pathname.indexOf('/settings')>=0||location.hash.indexOf('/settings')>=0)";
        do {
            java.util.concurrent.atomic.AtomicBoolean focused = new java.util.concurrent.atomic.AtomicBoolean();
            scenario.getScenario().onActivity(activity -> focused.set(activity.hasWindowFocus()));
            if (focused.get() && webJsTrue(settingsRoute)) {
                Bitmap shot = androidx.test.platform.app.InstrumentationRegistry
                        .getInstrumentation().getUiAutomation().takeScreenshot();
                if (shot != null) {
                    boolean painted;
                    try { painted = RenderedSurfaceProbe.hasUiContrast(shot); }
                    finally { shot.recycle(); }
                    if (painted && webJsTrue(settingsRoute)) {
                        scenario.getScenario().onActivity(activity -> focused.set(activity.hasWindowFocus()));
                        if (focused.get()) return;
                    }
                }
            }
            SystemClock.sleep(350);
        } while (SystemClock.elapsedRealtime() < paintDeadline);
        fail("No readable focused Settings pixels after native ad failure");
    }

    private boolean webJsTrue(String expression) throws Exception {
        CountDownLatch done = new CountDownLatch(1);
        AtomicReference<String> response = new AtomicReference<>("");
        scenario.getScenario().onActivity(activity -> {
            WebView web = findWebView(activity.getWindow().getDecorView());
            if (web == null) { done.countDown(); return; }
            web.evaluateJavascript("(function(){try{return !!(" + expression +
                    ");}catch(e){return false;}})()", value -> {
                response.set(value);
                done.countDown();
            });
        });
        return done.await(2500L, TimeUnit.MILLISECONDS) && "true".equals(response.get());
    }

    @Test
    public void webAppSafeAreaVariablesAndNavigationRender() throws Exception {
        com.getcapacitor.JSObject ui = awaitNativeLayout();
        double width = ui.optDouble("viewportWidth", -1);
        double height = ui.optDouble("viewportHeight", -1);
        assertTrue("WebView viewport not measured: " + ui, width > 100 && height > 100);
        assertTrue("Bottom navigation not visible: " + ui,
                ui.optDouble("navWidth", -1) > 0 &&
                ui.optDouble("navHeight", -1) >= 36);
        assertTrue("Bottom bar outside viewport: " + ui,
                ui.optDouble("navBottom", 10000) <= height + 3);
        assertTrue("Insets not measured: " + ui, ui.optBoolean("nativeInsetsReady", false));
        assertEquals("Gallery DOM geometry must satisfy the shared contract: " + ui,
                "OK", ui.optString("layoutIssue", "NO_GEOMETRY_VERDICT"));
    }

    @Test
    public void screenshotSafeAreaAndBottomNavigationArePresent() throws Exception {
        com.getcapacitor.JSObject ui = awaitNativeLayout();
        assertTrue("Content overlaps Android status/cutout: " + ui,
                ui.optDouble("contentTop", -100) >= ui.optDouble("safeTop", 10000) - 3);
        assertTrue("Navigation outside screen: " + ui,
                ui.optDouble("navBottom", 10000) <= ui.optDouble("viewportHeight", 0) + 3);
    }

    @Test
    public void bottomNavigationHitTargetsStayAboveSystemControls() throws Exception {
        com.getcapacitor.JSObject ui = awaitNativeLayout();
        assertFalse("Bottom tabs hidden by IME: " + ui, ui.optBoolean("imeOpen", true));
        assertEquals("Require all 3 tabs: " + ui, 3, ui.optInt("links", -1));
        assertTrue("Tab targets below 40px: " + ui,
                ui.optDouble("minLinkHeight", 0) >= 48 &&
                ui.optDouble("minLinkWidth", 0) > 0);
        assertTrue("Tab overlaps system bar: " + ui,
                ui.optDouble("maxLinkBottom", 10000) <=
                ui.optDouble("navInnerBottom", -1000) + 3);
        assertTrue("Tab overlaps side cutout: " + ui,
                ui.optDouble("minLinkLeft", -1000) >= ui.optDouble("navInnerLeft", 1000) - 3 &&
                ui.optDouble("maxLinkRight", 1000) <= ui.optDouble("navInnerRight", -1000) + 3);
    }

    @Test
    public void statusAndNavigationInsetsRemainWithinDisplayBounds() {
        scenario.getScenario().onActivity(activity -> {
            View root = activity.getWindow().getDecorView();
            WindowInsetsCompat current = ViewCompat.getRootWindowInsets(root);
            if (current == null) return;
            Insets bars = current.getInsets(
                WindowInsetsCompat.Type.systemBars()
                | WindowInsetsCompat.Type.displayCutout()
                | WindowInsetsCompat.Type.captionBar());
            assertTrue("Top OS bar cannot exceed display", bars.top <= root.getHeight());
            assertTrue("Bottom OS bar cannot exceed display", bars.bottom <= root.getHeight());
            assertTrue("Side bars cannot exceed display", bars.left <= root.getWidth());
            assertTrue("Side bars cannot exceed display", bars.right <= root.getWidth());
        });
    }

    @Test
    public void activityDoesNotLockOrientationOrResizing() {
        scenario.getScenario().onActivity(activity -> {
            assertEquals("Must allow portrait, landscape and foldable changes",
                    ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED,
                    activity.getRequestedOrientation());
            assertTrue("The WebView must have a valid parent",
                    findWebView(activity.getWindow().getDecorView()).getParent() != null);
        });
    }
}
