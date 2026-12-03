package app.lovable.privacygallery;

import androidx.test.ext.junit.runners.AndroidJUnit4;
import org.junit.Test;
import org.junit.runner.RunWith;

import static org.junit.Assert.*;

/**
 * Real compiled Android build-type contract. This test does not contact
 * AdMob, request consent, display an ad, or touch any user media.
 */
@RunWith(AndroidJUnit4.class)
public class NativeAdBuildPolicyTest {
    @Test
    public void installedDebugApkNeverSelectsProductionAdUnits() {
        assertTrue("Device CI must use the test-ads debug APK", BuildConfig.USE_TEST_ADS);
        assertTrue("Debug-only fallback must not be used in release",
                BuildConfig.DEBUG_CONSENT_FALLBACK_MS > 0);
        String bogusProductionUnit = "production-ad-unit-should-not-be-used";
        assertEquals(NativeAdUnitPolicy.GOOGLE_TEST_NATIVE_UNIT,
                NativeAdUnitPolicy.select(BuildConfig.USE_TEST_ADS, bogusProductionUnit));
        assertNotEquals(bogusProductionUnit,
                NativeAdUnitPolicy.select(BuildConfig.USE_TEST_ADS, bogusProductionUnit));
    }

    @Test
    public void productionBranchSelectsTheProvidedProductionUnitExactly() {
        String actualProductionUnit = "opaque-production-native-unit";
        assertEquals(actualProductionUnit,
                NativeAdUnitPolicy.select(false, actualProductionUnit));
        assertNotEquals(NativeAdUnitPolicy.GOOGLE_TEST_NATIVE_UNIT,
                NativeAdUnitPolicy.select(false, actualProductionUnit));
    }

    @Test
    public void resolvedConsentDenialCannotEnableDebugAdFallback() {
        assertTrue(NativeAdsPlugin.canUsePendingDebugFallback(true, 10_000L, false, false));
        assertFalse(NativeAdsPlugin.canUsePendingDebugFallback(true, 10_000L, true, false));
        assertFalse(NativeAdsPlugin.canUsePendingDebugFallback(false, 10_000L, false, false));
        assertFalse(NativeAdsPlugin.canUsePendingDebugFallback(true, 0L, false, false));
        assertFalse(NativeAdsPlugin.canUsePendingDebugFallback(true, 10_000L, false, true));
    }

    @Test
    public void privacyOptionsCannotOverlapRealStartupOrAnExistingForm() {
        assertFalse(NativeAdsPlugin.canOpenPrivacyOptions(false, false));
        assertFalse(NativeAdsPlugin.canOpenPrivacyOptions(false, true));
        assertFalse(NativeAdsPlugin.canOpenPrivacyOptions(true, true));
        assertTrue(NativeAdsPlugin.canOpenPrivacyOptions(true, false));
    }

    @Test
    public void privacyFormCannotAcquireDelayedDebugFallback() {
        assertFalse(NativeAdsPlugin.canUsePendingDebugFallback(
                true, 10_000L, false, false, true));
        assertTrue(NativeAdsPlugin.canUsePendingDebugFallback(
                true, 10_000L, false, false, false));
        assertFalse(NativeAdsPlugin.canUsePendingDebugFallback(
                false, 10_000L, false, false, false));
    }

    @Test
    public void realUmpDenialOverridesExpiredDebugPermission() {
        assertTrue("Pending debug request may show test ad",
                NativeAdsPlugin.effectiveAdPermission(true, true, false));
        assertFalse("Debug fallback cleared by a completed UMP refusal",
                NativeAdsPlugin.effectiveAdPermission(true, false, false));
        assertFalse("Release never allows debug fallback",
                NativeAdsPlugin.effectiveAdPermission(false, true, false));
        assertTrue("Real permitted consent still works",
                NativeAdsPlugin.effectiveAdPermission(false, false, true));
    }

    @Test
    public void onlyExplicitCurrentConsentPermitsAdFailureBackoff() {
        com.getcapacitor.JSObject snapshot = new com.getcapacitor.JSObject();
        assertFalse(NativeAdsPlugin.permitsFailureBackoff(null));
        assertFalse(NativeAdsPlugin.permitsFailureBackoff(snapshot));
        snapshot.put("canRequestAds", false);
        assertFalse(NativeAdsPlugin.permitsFailureBackoff(snapshot));
        snapshot.put("canRequestAds", "true");
        assertFalse(NativeAdsPlugin.permitsFailureBackoff(snapshot));
        snapshot.put("canRequestAds", true);
        assertTrue(NativeAdsPlugin.permitsFailureBackoff(snapshot));
    }

    @Test
    public void activeConsentFormIsPendingRatherThanFinalRefusal() {
        assertEquals("CONSENT_PENDING", NativeAdsPlugin.blockedConsentReason(false, true, true));
        assertEquals("CONSENT_PENDING", NativeAdsPlugin.blockedConsentReason(null, true, false));
        assertEquals("CONSENT_PENDING", NativeAdsPlugin.blockedConsentReason(false, false, false));
        assertEquals("CONSENT_REQUIRED", NativeAdsPlugin.blockedConsentReason(false, true, false));
    }

    @Test
    public void eitherConsentFormBlocksCachedAndDebugAdPermission() {
        for (boolean startup : new boolean[]{false, true}) {
            for (boolean settings : new boolean[]{false, true}) {
                boolean blocked = NativeAdsPlugin.consentFormBlocksAds(startup, settings);
                assertEquals(startup || settings, blocked);
                assertEquals(!blocked, NativeAdsPlugin.effectiveAdPermissionForSnapshot(
                        false, false, true, blocked));
                assertEquals(!blocked, NativeAdsPlugin.effectiveAdPermissionForSnapshot(
                        true, true, false, blocked));
            }
        }
    }

    @Test
    public void deferredStartupFormRequiresForegroundAndCurrentGeneration() {
        assertTrue(NativeAdsPlugin.maySubmitDeferredStartupForm(true, true, true));
        assertFalse(NativeAdsPlugin.maySubmitDeferredStartupForm(true, false, true));
        assertFalse(NativeAdsPlugin.maySubmitDeferredStartupForm(true, true, false));
        assertFalse(NativeAdsPlugin.maySubmitDeferredStartupForm(false, true, true));
    }

    @Test
    public void synchronousFailureDoesNotReplayAmbiguousOrRecoveryRequests() {
        assertTrue(NativeAdsPlugin.mayRestartUnsubmittedConsent(false, false));
        assertFalse(NativeAdsPlugin.mayRestartUnsubmittedConsent(true, false));
        assertFalse(NativeAdsPlugin.mayRestartUnsubmittedConsent(false, true));
        assertFalse(NativeAdsPlugin.mayRestartUnsubmittedConsent(true, true));
    }

    @Test
    public void startupUpdateCallbacksCannotOverlapSubmittedForm() {
        assertTrue(NativeAdsPlugin.mayAcceptConsentUpdateCallback(false));
        assertFalse(NativeAdsPlugin.mayAcceptConsentUpdateCallback(true));
    }

    @Test
    public void consentRecoveryRequiresExplicitFailureAndOneVisibleOnlineAttempt() {
        assertTrue(NativeAdsPlugin.mayRetryConsentUpdate(true, false, true, true, false, true, false));
        assertFalse(NativeAdsPlugin.mayRetryConsentUpdate(false, false, true, true, false, true, false));
        assertFalse(NativeAdsPlugin.mayRetryConsentUpdate(true, true, true, true, false, true, false));
        assertFalse(NativeAdsPlugin.mayRetryConsentUpdate(true, false, false, true, false, true, false));
        assertFalse(NativeAdsPlugin.mayRetryConsentUpdate(true, false, true, false, false, true, false));
        assertFalse(NativeAdsPlugin.mayRetryConsentUpdate(true, false, true, true, true, true, false));
        assertFalse(NativeAdsPlugin.mayRetryConsentUpdate(true, false, true, true, false, false, false));
        assertFalse(NativeAdsPlugin.mayRetryConsentUpdate(true, false, true, true, false, true, true));
        assertFalse(NativeAdsPlugin.mayRetryConsentUpdate(true, false, true, true, false, true, null));
    }

    @Test
    public void failedUmpReadCannotArmDeferredDebugFallback() {
        assertFalse(NativeAdsPlugin.canUsePendingDebugFallbackForSnapshot(
                true, 10_000L, false, null, false));
        assertTrue(NativeAdsPlugin.canUsePendingDebugFallbackForSnapshot(
                true, 10_000L, false, false, false));
        assertFalse(NativeAdsPlugin.canUsePendingDebugFallbackForSnapshot(
                false, 10_000L, false, false, false));
        assertFalse(NativeAdsPlugin.canUsePendingDebugFallbackForSnapshot(
                true, 10_000L, true, false, false));
    }

    @Test
    public void failedUmpReadCannotAuthorizeEvenDebugAds() {
        for (boolean testAds : new boolean[] {false, true})
            for (boolean fallback : new boolean[] {false, true})
                assertFalse(NativeAdsPlugin.effectiveAdPermissionForSnapshot(
                        testAds, fallback, null, false));
        assertTrue(NativeAdsPlugin.effectiveAdPermissionForSnapshot(false, false, true, false));
        assertTrue(NativeAdsPlugin.effectiveAdPermissionForSnapshot(true, true, false, false));
        assertFalse(NativeAdsPlugin.effectiveAdPermissionForSnapshot(true, true, true, true));
    }

    @Test
    public void openPrivacyFormSuspendsBothRealAndTestAdPermission() {
        for (boolean testAds : new boolean[] { false, true }) {
            for (boolean debugFallback : new boolean[] { false, true }) {
                for (boolean umpAllows : new boolean[] { false, true }) {
                    assertFalse(NativeAdsPlugin.effectiveAdPermission(
                            testAds, debugFallback, umpAllows, true));
                    assertEquals(NativeAdsPlugin.effectiveAdPermission(
                            testAds, debugFallback, umpAllows),
                            NativeAdsPlugin.effectiveAdPermission(
                                    testAds, debugFallback, umpAllows, false));
                }
            }
        }
    }

    @Test
    public void consentSettingsAndBuildInfoMatchDebugPolicy() {
        // A different network type or launcher mode must never select an
        // actual production unit inside an unsigned debug APK.
        assertTrue(BuildConfig.USE_TEST_ADS);
        assertEquals(NativeAdUnitPolicy.GOOGLE_TEST_NATIVE_UNIT,
                NativeAdUnitPolicy.select(true, "bad-user-supplied-production-id"));
    }
}
