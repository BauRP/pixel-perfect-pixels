package app.lovable.privacygallery;

import android.app.Activity;
import android.webkit.WebView;
import android.view.View;
import android.os.Build;
import android.graphics.Color;
import androidx.core.view.WindowCompat;

import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Reports actual OS system bar and cutout insets to the WebView.
 * Android 7+; responds to gesture/three-button navigation changes,
 * display cutouts, rotations and multi-window resizing automatically.
 */
@CapacitorPlugin(name = "SystemInsets")
public class SystemInsetsPlugin extends Plugin {
    // Only delivered OS events participate in event deduplication. Snapshot
    // reads are independent and must not suppress the next real push.
    private String lastPublishedInsets = null;
    private long lastPublishedWindow = Long.MIN_VALUE;
    // Process-wide sequence avoids out-of-order deliveries between OS
    // events and explicit reads, including plugin recreation.
    private static final java.util.concurrent.atomic.AtomicLong NEXT_REVISION =
            new java.util.concurrent.atomic.AtomicLong();
    private WebView observedWebView;
    private volatile boolean destroyed;
    private volatile boolean foreground = true;
    private final java.util.concurrent.atomic.AtomicLong windowEpoch =
            new java.util.concurrent.atomic.AtomicLong();

    private static long activityWindow(Activity owner) {
        return owner instanceof MainActivity
                ? ((MainActivity) owner).getLayoutWindowGeneration() : -1L;
    }

    private boolean currentWindow(Activity owner, long epoch, long nativeWindow) {
        return !destroyed && owner instanceof MainActivity && owner == getActivity()
                && !owner.isFinishing() && !owner.isDestroyed()
                && BootRecoveryPolicy.isCurrentSystemWindow(epoch, windowEpoch.get(),
                        nativeWindow, activityWindow(owner), foreground);
    }
    private final java.util.concurrent.atomic.AtomicBoolean firstReadLogged =
            new java.util.concurrent.atomic.AtomicBoolean();
    private boolean firstMeasuredLogged;
    private boolean firstPendingLogged;

    /** One consistent snapshot for changes and for the first JS request. */
    private JSObject snapshot(View view, WindowInsetsCompat windowInsets) {
        Insets bars = windowInsets.getInsets(
                WindowInsetsCompat.Type.statusBars()
                | WindowInsetsCompat.Type.navigationBars()
                | WindowInsetsCompat.Type.displayCutout()
                | WindowInsetsCompat.Type.captionBar());
        Insets mandatory = windowInsets.getInsets(
                WindowInsetsCompat.Type.mandatorySystemGestures());
        Insets ime = windowInsets.getInsets(WindowInsetsCompat.Type.ime());
        float density = view.getResources().getDisplayMetrics().density;
        if (density <= 0) density = 1f;
        JSObject result = new JSObject();
        result.put("top", Math.ceil(bars.top / density));
        result.put("bottom", Math.ceil(Math.max(bars.bottom, mandatory.bottom) / density));
        result.put("left", Math.ceil(bars.left / density));
        result.put("right", Math.ceil(bars.right / density));
        // Do not mistake a transient IME visibility flag for an actual
        // keyboard covering the app's bottom navigation controls.
        final int thresholdPx = Math.round(48f * density);
        boolean keyboardOverlapsBottom =
                windowInsets.isVisible(WindowInsetsCompat.Type.ime())
                && ime.bottom > Math.max(bars.bottom, mandatory.bottom) + thresholdPx;
        result.put("keyboardVisible", keyboardOverlapsBottom);
        // A numeric zero is NOT proof that Android actually measured 0px
        // bars. The JS shell must not mark its safe-area ready until a real
        // WindowInsetsCompat instance has been observed.
        result.put("measured", true);
        return result;
    }

    private void publish(JSObject next) {
        String signature = next.toString();
        if (destroyed || !foreground) return;
        // Insets are snapshots, not a historical event stream. Capacitor's
        // retained notifications can replay obsolete rotations on the next
        // listener registration. JS explicitly reads the current OS insets
        // after registration, so never accumulate a pre-subscription backlog.
        if (!hasListeners("insetsChanged")) {
            lastPublishedInsets = null;
            return;
        }
        // Activity recreation can deliver one final WindowInsets callback
        // after the old Capacitor JavaScript bridge has been detached.
        // The old listener then throws "triggerEvent of undefined" and
        // cannot be allowed to re-enter a destroyed WebView.
        Activity activity = getActivity();
        if (activity == null || activity.isFinishing() || activity.isDestroyed()
                || getBridge() == null || getBridge().getWebView() == null
                || !getBridge().getWebView().isAttachedToWindow()) return;
        final long generation = activityWindow(activity);
        if (!BootRecoveryPolicy.shouldPublishInsets(signature, lastPublishedInsets,
                generation, lastPublishedWindow)) return;
        try {
            // The signature above intentionally excludes this sequence,
            // so identical physical OS events still coalesce.
            next.put("revision", NEXT_REVISION.incrementAndGet());
            next.put("windowGeneration", generation);
            notifyListeners("insetsChanged", next, false);
            lastPublishedInsets = signature;
            lastPublishedWindow = generation;
        } catch (RuntimeException unavailable) {
            // A detached bridge must not throw from OS layout dispatch.
            // Leave the signature uncommitted for the next real measurement.
        }
    }

    @Override
    public void load() {
        super.load();
        final Activity activity = getActivity();
        if (activity == null || activity.isFinishing() || activity.isDestroyed()) return;
        activity.runOnUiThread(() -> {
            if (destroyed || activity.isFinishing() || activity.isDestroyed() || getBridge() == null) return;
            final WebView webView = getBridge().getWebView();
            if (webView == null) return;
            observedWebView = webView;
            ViewCompat.setOnApplyWindowInsetsListener(webView, (view, insets) -> {
                publish(snapshot(view, insets));
                return insets; // Never consume system insets.
            });
            // The native WebView may attach after the plugin has loaded.
            webView.post(() -> {
                if (!destroyed && observedWebView == webView) ViewCompat.requestApplyInsets(webView);
            });
        });
    }

    @Override
    protected void handleOnPause() {
        foreground = false;
        windowEpoch.incrementAndGet();
        lastPublishedInsets = null;
        super.handleOnPause();
    }

    @Override
    protected void handleOnResume() {
        windowEpoch.incrementAndGet();
        foreground = true;
        lastPublishedInsets = null;
        super.handleOnResume();
    }

    @Override
    protected void handleOnDestroy() {
        destroyed = true;
        foreground = false;
        windowEpoch.incrementAndGet();
        WebView oldView = observedWebView;
        observedWebView = null;
        if (oldView != null) ViewCompat.setOnApplyWindowInsetsListener(oldView, null);
        super.handleOnDestroy();
    }

    /**
     * Contrast-correct native status/nav bar icons on both light and dark themes.
     * Android 7 has no dark navigation icons: use a dark nav-bar background there.
     */
    @PluginMethod
    public void setSystemBarAppearance(PluginCall call) {
        final boolean light = call.getBoolean("lightBackground", false);
        final Activity activity = getActivity();
        if (activity == null || activity.isFinishing() || activity.isDestroyed()) {
            call.reject("Activity is no longer active");
            return;
        }
        final long epoch = windowEpoch.get();
        final long nativeWindow = activityWindow(activity);
        activity.runOnUiThread(() -> {
            if (!currentWindow(activity, epoch, nativeWindow)) {
                call.reject("System bar request belongs to an inactive window");
                return;
            }
            WindowCompat.getInsetsController(activity.getWindow(),
                    activity.getWindow().getDecorView())
                .setAppearanceLightStatusBars(light);
            WindowCompat.getInsetsController(activity.getWindow(),
                    activity.getWindow().getDecorView())
                .setAppearanceLightNavigationBars(light);
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O && light) {
                activity.getWindow().setNavigationBarColor(Color.BLACK);
            } else {
                activity.getWindow().setNavigationBarColor(Color.TRANSPARENT);
            }
            call.resolve();
        });
    }

    /**
     * UI-only readiness handshake. Native progress=100 does not guarantee
     * that React rendered (observed on Android 10/13 emulator WebViews).
     * A genuine AppShell mount is the sole condition for cancelling the
     * one-time native boot watchdog.
     */
    @PluginMethod
    public void signalUiReady(PluginCall call) {
        final Activity activity = getActivity();
        if (!(activity instanceof MainActivity) || activity.isFinishing() || activity.isDestroyed()) {
            call.reject("Gallery activity is not available");
            return;
        }
        // Resolve only after the Activity has actually consumed the
        // evidence on the UI thread, not merely queued a Runnable.
        ((MainActivity) activity).onGalleryUiReady(call.getData(), call::resolve,
                reason -> call.reject("Gallery layout evidence unavailable", reason));
    }

    @PluginMethod
    public void getInsets(PluginCall call) {
        if (firstReadLogged.compareAndSet(false, true))
            android.util.Log.i("NovaGalleryBoot", "Insets bridge request received");
        // JS may request insets before an onApplyWindowInsets event arrives.
        // Obtain a fresh root snapshot on the UI thread, and keep the
        // subscription for later changes (rotation/buttons/gestures/keyboard).
        final Activity activity = getActivity();
        if (activity == null || activity.isFinishing() || activity.isDestroyed()) {
            call.reject("Activity is no longer active");
            return;
        }
        final long epoch = windowEpoch.get();
        final long nativeWindow = activityWindow(activity);
        activity.runOnUiThread(() -> {
            if (!currentWindow(activity, epoch, nativeWindow)) {
                call.reject("Insets request belongs to an inactive window");
                return;
            }
            WebView web = getBridge() == null ? null : getBridge().getWebView();
            View source = web != null ? web : activity.getWindow().getDecorView();
            WindowInsetsCompat current = ViewCompat.getRootWindowInsets(source);
            if (current == null && web != null) {
                // Early startup: the decor view can already have insets
                // before the child WebView is attached.
                source = activity.getWindow().getDecorView();
                current = ViewCompat.getRootWindowInsets(source);
            }
            if (current != null) {
                // A read MUST NOT emit an "insetsChanged" event back to JS:
                // the listener then remeasures the frame and asks getInsets
                // again, creating a feedback loop during startup/rotation.
                // Real OS WindowInsets events continue through publish() in
                // onApplyWindowInsets, so gesture/3-button/IME updates remain.
                JSObject measured = snapshot(source, current);
                if (!firstMeasuredLogged) {
                    firstMeasuredLogged = true;
                    android.util.Log.i("NovaGalleryBoot", "Insets bridge measured reply");
                }
                measured.put("revision", NEXT_REVISION.incrementAndGet());
                measured.put("windowGeneration", nativeWindow);
                call.resolve(measured);
                return;
            }
            // Empty snapshot is NOT proof that system bars are zero.
            ViewCompat.requestApplyInsets(source);
            JSObject pending = new JSObject();
            pending.put("measured", false);
            pending.put("windowGeneration", nativeWindow);
            pending.put("revision", NEXT_REVISION.incrementAndGet());
            if (!firstPendingLogged) {
                firstPendingLogged = true;
                android.util.Log.i("NovaGalleryBoot", "Insets bridge pending reply");
            }
            call.resolve(pending);
        });
    }
}
