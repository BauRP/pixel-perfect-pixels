#!/usr/bin/env python3
"""Static Android 7–17 configuration guard; does not claim runtime validation."""
from pathlib import Path
import re
ROOT = Path(__file__).resolve().parent.parent
def read(p):
    return (ROOT / p).read_text(encoding="utf-8")
def check(label, pattern, source):
    if not re.search(pattern, read(source), re.M):
        raise SystemExit("SDK compatibility regression: " + label + " (" + source + ")")
    print("OK:", label)

for label,pattern in (
    ("Android 7 minSdk 24", r"^\s*minSdkVersion\s*=\s*24\b"),
    ("Production compileSdk 37", r"^\s*compileSdkVersion\s*=\s*37\b"),
    ("Production targetSdk 37", r"^\s*targetSdkVersion\s*=\s*37\b"),
    ("Kotlin 2.2.20", r"kotlin_version\s*=\s*'2\.2\.20'"),
):
    check(label,pattern,"android/variables.gradle")
check("Android Gradle plugin 9.2",r"com\.android\.tools\.build:gradle:9\.2\.0","android/build.gradle")
check("Gradle wrapper 9.4.1",r"gradle-9\.4\.1-bin\.zip","android/gradle/wrapper/gradle-wrapper.properties")
for workflow in ("build.yml", "android-device-smoke.yml", "android-api37-probe.yml", "signed-release-candidate.yml"):
    check("CI Android SDK 37: " + workflow, r"platforms;android-37\.0 build-tools;37\.0\.0", ".github/workflows/" + workflow)
for setting in ("android.builtInKotlin", "android.newDsl", "android.onlyEnableUnitTestForTheTestedBuildType"):
    check("AGP9 compatibility: " + setting, r"^" + re.escape(setting) + r"=false$", "android/gradle.properties")
check("CI runs SDK guard",r"python3 scripts/check_android_compat\.py",".github/workflows/build.yml")
check("Native insets registered",r"registerPlugin\(SystemInsetsPlugin\.class\)","android/app/src/main/java/app/lovable/privacygallery/MainActivity.java")
check("Native https origin",r'androidScheme:\s*"https"',"capacitor.config.ts")
check("Bundled Capacitor origin",r'"androidScheme":\s*"https"',"android/app/src/main/assets/capacitor.config.json")
# Capacitor 8 defaults to injecting safe-area CSS and padding the WebView's
# parent. The gallery already applies real WindowInsetsCompat itself, so two
# listeners cause double offsets and old Chromium lifecycle races.
check("Single native insets owner in TS config",
      r'SystemBars:\s*\{\s*insetsHandling:\s*"disable"',
      "capacitor.config.ts")
check("Single native insets owner in bundled config",
      r'"SystemBars":\s*\{\s*"insetsHandling":\s*"disable"',
      "android/app/src/main/assets/capacitor.config.json")
check("Native non-WebView boot fallback",r'showNativeBootFallback\(',"android/app/src/main/java/app/lovable/privacygallery/MainActivity.java")
check("WebView repaints without local page reload after resize",r'web\.requestLayout\(\);\s*web\.postInvalidate\(\);',"android/app/src/main/java/app/lovable/privacygallery/MainActivity.java")
check("Android 7+ multi-window insets refreshed",r'void onMultiWindowModeChanged\(boolean\s+\w+,\s*Configuration\s+\w+\)',"android/app/src/main/java/app/lovable/privacygallery/MainActivity.java")
# Capacitor 4+ constructs the bridge inside super.onCreate.
# All local plugins must be registered before that point.
activity = read("android/app/src/main/java/app/lovable/privacygallery/MainActivity.java")
creation = re.search(r"void onCreate\(Bundle savedInstanceState\)\s*\{(.*?)applyTransparentStatusBar\(", activity, re.S)
if not creation:
    raise SystemExit("Cannot inspect MainActivity.onCreate")
body = creation.group(1)
super_at = body.find("super.onCreate(savedInstanceState)")
if super_at < 0:
    raise SystemExit("Capacitor BridgeActivity.onCreate not called")
for name in ("SecureVaultPlugin", "NativeAdsPlugin", "SystemInsetsPlugin"):
    registration = body.find("registerPlugin(" + name + ".class)")
    if registration < 0 or registration > super_at:
        raise SystemExit(name + " must be registered BEFORE super.onCreate")
print("OK: all three local Capacitor plugins register before the bridge starts")
# The optional old-provider renderer diagnostics and software layer change
# must never bypass the independent native recovery or normal one-shot reload.
reload_method = activity.split("private void reloadStalledLocalDocument(WebView web) {", 1)[1].split("private static boolean isEmulatorRuntime()", 1)[0]
arm = reload_method.index("mainHandler.postDelayed(nativeBootFallback, 20000L)")
assert arm < reload_method.index('probeMissingGallery(web, "before-reload")')
assert arm < reload_method.index("web.setLayerType(View.LAYER_TYPE_SOFTWARE, null)")
assert re.search(r"try\s*\{\s*web\.setLayerType\(View\.LAYER_TYPE_SOFTWARE, null\);.*?\}\s*catch\s*\(RuntimeException unavailable\)", reload_method, re.S), "Optional software switch must be isolated"
assert reload_method.count("web.reload();") == 1, "Keep one normal reload"
assert re.search(r"try\s*\{\s*installEmulatorRendererHealthObserver\(getBridge\(\)\.getWebView\(\)\);\s*\}\s*catch\s*\(RuntimeException unavailable\)", body), "Diagnostic observer must not abort startup"
print("OK: optional legacy renderer operations cannot bypass native boot recovery")
# Optional synchronous paint acquisition failures are inconclusive, not
# permission to restart. The existing prerequisite budget must be retained.
assert re.search(r'catch\s*\(RuntimeException error\)\s*\{[^}]*"Skipping compositor check"[^}]*retryPaintPrerequisites\(\);\s*return;', activity), "Allocation exception must retain bounded paint recheck"
assert re.search(r'catch\s*\(RuntimeException error\)\s*\{\s*paintCopyPending = false;\s*sample\.recycle\(\);[^}]*"Unable to sample Android window"[^}]*retryPaintPrerequisites\(\);', activity), "Synchronous PixelCopy failure must release resources and retain bounded paint recheck"
print("OK: synchronous optional paint failures retain the existing bounded recheck")
for permission in ("READ_MEDIA_IMAGES","READ_MEDIA_VIDEO","READ_MEDIA_VISUAL_USER_SELECTED","READ_EXTERNAL_STORAGE"):
    check(permission,r"android\.permission\."+permission+r"\b","android/app/src/main/AndroidManifest.xml")
print("Minimum API 24, build/target API 37. Runtime compatibility requires separate evidence.")
