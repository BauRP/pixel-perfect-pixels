"""Static guard for release-only advertising settings.

The Android instrumented policy test covers the installed *debug* variant.
This separate check prevents mistakes in build.gradle that could silently
place debug consent bypasses or test IDs into the release variant.
"""
import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
BUILD = ROOT / "android/app/build.gradle"
PLUGIN = ROOT / "android/app/src/main/java/app/lovable/privacygallery/NativeAdsPlugin.java"
POLICY = ROOT / "android/app/src/main/java/app/lovable/privacygallery/NativeAdUnitPolicy.java"


def branch(body: str, name: str) -> str:
    # Gradle buildTypes contain nested braces in interpolated values.
    # Use a brace-aware parser rather than a one-level regular expression.
    # Restrict matching to buildTypes: signingConfigs also has a release block.
    build_types = re.search(r"\bbuildTypes\s*\{", body)
    if build_types is None:
        raise AssertionError("Missing Android buildTypes block")
    match = re.search(r"(?m)^\s*" + re.escape(name) + r"\s*\{", body[build_types.end():])
    if match is None:
        raise AssertionError(f"Missing Android {name} build type")
    start = build_types.end() + match.end()
    depth = 1
    for offset in range(start, len(body)):
        if body[offset] == "{":
            depth += 1
        elif body[offset] == "}":
            depth -= 1
            if depth == 0:
                return body[start:offset]
    raise AssertionError(f"Unclosed Android {name} build type")

class NativeAdBuildPolicyTest(unittest.TestCase):
    def test_debug_and_release_build_type_contract(self):
        content = BUILD.read_text(encoding="utf-8")
        debug = branch(content, "debug")
        release = branch(content, "release")
        self.assertRegex(debug, r'buildConfigField\s+"boolean",\s*"USE_TEST_ADS",\s*"true"')
        self.assertRegex(release, r'buildConfigField\s+"boolean",\s*"USE_TEST_ADS",\s*"false"')
        self.assertRegex(release, r'buildConfigField\s+"long",\s*"DEBUG_CONSENT_FALLBACK_MS",\s*"0L"')
        self.assertRegex(release, r'buildConfigField\s+"String",\s*"UMP_DEBUG_GEOGRAPHY",\s*"\\\"\\\""')
        self.assertRegex(release, r'buildConfigField\s+"String",\s*"UMP_TEST_DEVICE_ID",\s*"\\\"\\\""')
        self.assertRegex(release, r'manifestPlaceholders\s*=\s*\[nativeAdDebuggerEnabled:\s*"false"\]')
        self.assertIn('debuggable false', release)

    def test_plugin_uses_one_build_config_driven_policy(self):
        plugin = PLUGIN.read_text(encoding="utf-8")
        policy = POLICY.read_text(encoding="utf-8")
        self.assertIn('NativeAdUnitPolicy.select(BuildConfig.USE_TEST_ADS, prodId)', plugin)
        # The permission gate now uses one explicit helper so a completed UMP
        # refusal can revoke a temporary debug-only fallback.
        self.assertIn('effectiveAdPermissionForSnapshot(BuildConfig.USE_TEST_ADS, debugConsentFallback,', plugin)
        self.assertIn('umpAllowsAds != null && effectiveAdPermission(useTestAds, debugFallback,', plugin)
        self.assertIn('readUmpPermission(), isConsentFormBlockingAds())', plugin)
        self.assertIn('consentFormBlocksAds(startupFormOwnsConsent, privacyFormOwner.get() != null)', plugin)
        self.assertIn('debugConsentFallback = false;', plugin)
        self.assertIn('return umpAllowsAds || (useTestAds && debugFallback);', plugin)
        self.assertIn('GOOGLE_TEST_NATIVE_UNIT', policy)
        self.assertIn('return useTestAds ? GOOGLE_TEST_NATIVE_UNIT : productionUnit;', policy)
        self.assertNotIn('BuildConfig.DEBUG ?', plugin)


class PackagedReleaseManifestTest(unittest.TestCase):
    def test_valid_release_and_rejection_of_wrong_metadata(self):
        from verify_release_manifest import verify_manifest, verify_manifest_pair
        xml = """<manifest xmlns:android="http://schemas.android.com/apk/res/android"
          package="app.lovable.privacygallery" android:versionCode="257">
          <uses-sdk android:minSdkVersion="24" android:targetSdkVersion="36"/>
          <uses-permission android:name="com.google.android.gms.permission.AD_ID"/>
          <uses-permission android:name="android.permission.READ_MEDIA_IMAGES"/>
          <uses-permission android:name="android.permission.READ_MEDIA_VIDEO"/>
          <uses-permission android:name="android.permission.READ_MEDIA_VISUAL_USER_SELECTED"/>
          <uses-permission android:name="android.permission.READ_EXTERNAL_STORAGE" android:maxSdkVersion="32"/>
          <uses-permission android:name="android.permission.WRITE_EXTERNAL_STORAGE" android:maxSdkVersion="29"/>
          <application android:debuggable="false" android:allowBackup="false" android:usesCleartextTraffic="false" android:resizeableActivity="true">
            <activity android:name="app.lovable.privacygallery.MainActivity" android:resizeableActivity="true" android:exported="true">
              <intent-filter>
                <action android:name="android.intent.action.MAIN"/>
                <category android:name="android.intent.category.LAUNCHER"/>
              </intent-filter>
            </activity>
            <provider android:name="androidx.core.content.FileProvider" android:authorities="app.lovable.privacygallery.fileprovider" android:exported="false" android:grantUriPermissions="true">
              <meta-data android:name="android.support.FILE_PROVIDER_PATHS" android:resource="@xml/file_paths"/>
            </provider>
            <meta-data android:name="com.google.android.gms.ads.APPLICATION_ID" android:value="ca-app-pub-9902253594429663~9587409077"/>
            <meta-data android:name="com.google.android.gms.ads.flag.NATIVE_AD_DEBUGGER_ENABLED" android:value="false"/>
          </application>
        </manifest>"""
        verify_manifest(xml, "257", 36)
        target37 = xml.replace('android:targetSdkVersion="36"', 'android:targetSdkVersion="37"')
        verify_manifest(target37, "257")
        verify_manifest_pair(target37, target37, "257")
        # The Play bundle is independently validated, not inferred from APK.
        for bundle in (xml, target37.replace('android:versionCode="257"', 'android:versionCode="258"'),
                       target37.replace('android:debuggable="false"', 'android:debuggable="true"'),
                       target37.replace('</manifest>', '<uses-permission android:name="android.permission.INTERNET"/></manifest>'),
                       target37.replace('</manifest>', '<uses-sdk android:minSdkVersion="24" android:targetSdkVersion="37"/></manifest>')):
            with self.subTest(bundle=bundle), self.assertRaises(ValueError):
                verify_manifest_pair(target37, bundle, "257")
        with self.assertRaises(ValueError):
            verify_manifest(xml, "257")
        with self.assertRaises(ValueError):
            verify_manifest(xml, "257", 37)
        with self.assertRaises(ValueError):
            verify_manifest(target37, "257", 38)
        for old, new in (
            ('android:debuggable="false"', 'android:debuggable="true"'),
            ('android:value="false"', 'android:value="true"'),
            ('android:allowBackup="false"', 'android:allowBackup="true"'),
            ('android:targetSdkVersion="36"', 'android:targetSdkVersion="37"'),
            ('android:versionCode="257"', 'android:versionCode="1"'),
            ('ca-app-pub-9902253594429663~9587409077', 'wrong'),
            ('com.google.android.gms.permission.AD_ID', 'android.permission.MANAGE_EXTERNAL_STORAGE'),
            ('android.permission.READ_MEDIA_VISUAL_USER_SELECTED', 'android.permission.MISSING'),
            ('android:maxSdkVersion="32"', 'android:maxSdkVersion="33"'),
            ('android:maxSdkVersion="29"', 'android:maxSdkVersion="32"'),
            ('android:resizeableActivity="true"', 'android:resizeableActivity="false"'),
            ('android:exported="false"', 'android:exported="true"'),
            ('android:grantUriPermissions="true"', 'android:grantUriPermissions="false"'),
            ('android:exported="true"', 'android:exported="false"'),
            ('android.intent.action.MAIN', 'android.intent.action.VIEW'),
            ('android.intent.category.LAUNCHER', 'android.intent.category.DEFAULT'),
            ('androidx.core.content.FileProvider', 'wrong.Provider'),
            ('android.support.FILE_PROVIDER_PATHS', 'wrong.paths'),
            ('android:resource="@xml/file_paths"', 'android:resource=""'),
        ):
            with self.subTest(old=old), self.assertRaises(ValueError):
                verify_manifest(xml.replace(old, new), "257", 36)


if __name__ == "__main__":
    unittest.main()
