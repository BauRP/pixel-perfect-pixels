package app.lovable.privacygallery;

import org.junit.Test;
import static org.junit.Assert.*;

public class BootRecoveryPolicyTest {
    @Test public void unavailablePaintOnlyOffersExplicitRetryAfterExistingDeadline() {
        String home = "https://localhost/#/";
        assertTrue(BootRecoveryPolicy.canOfferUnverifiedPaintRetry(29,true,false,false,true,home,45000));
        assertTrue(BootRecoveryPolicy.canOfferUnverifiedPaintRetry(37,true,false,false,true,home,60000));
        assertFalse(BootRecoveryPolicy.canOfferUnverifiedPaintRetry(24,true,false,false,true,home,45000));
        assertFalse(BootRecoveryPolicy.canOfferUnverifiedPaintRetry(29,false,false,false,true,home,45000));
        assertFalse(BootRecoveryPolicy.canOfferUnverifiedPaintRetry(29,true,true,false,true,home,45000));
        assertFalse(BootRecoveryPolicy.canOfferUnverifiedPaintRetry(29,true,false,true,true,home,45000));
        assertFalse(BootRecoveryPolicy.canOfferUnverifiedPaintRetry(29,true,false,false,false,home,45000));
        assertFalse(BootRecoveryPolicy.canOfferUnverifiedPaintRetry(29,true,false,false,true,home,44999));
        assertFalse(BootRecoveryPolicy.canOfferUnverifiedPaintRetry(29,true,false,false,true,"https://localhost/#/safe",45000));
        assertFalse(BootRecoveryPolicy.canOfferUnverifiedPaintRetry(29,true,false,false,true,"https://localhost/#/settings",45000));
        assertFalse(BootRecoveryPolicy.canOfferUnverifiedPaintRetry(29,true,false,false,true,null,45000));
    }

    @Test public void rendererObservationCoversReproducedMatrix361FailuresOnly() {
        for (int sdk : new int[]{29,30,31,33}) {
            assertTrue(BootRecoveryPolicy.observeLegacyRendererOnEmulator(sdk, true));
            assertFalse(BootRecoveryPolicy.observeLegacyRendererOnEmulator(sdk, false));
        }
        for (int sdk : new int[]{24,25,26,27,28,32,34,35,36,37}) {
            assertFalse(BootRecoveryPolicy.observeLegacyRendererOnEmulator(sdk, true));
        }
    }
    @Test public void aosp74SettingsRecoveryIsLimitedToExactProviderCurrentRouteAndBudget() {
        String settings = "https://localhost/#/settings";
        String provider = "com.android.webview", version = "74.0.3729.185";
        assertTrue(BootRecoveryPolicy.canRecoverAospSettingsRaster(29,true,provider,version,false,true,false,true,settings,settings,5000));
        assertFalse(BootRecoveryPolicy.canRecoverAospSettingsRaster(30,true,provider,version,false,true,false,true,settings,settings,5000));
        assertFalse(BootRecoveryPolicy.canRecoverAospSettingsRaster(29,false,provider,version,false,true,false,true,settings,settings,5000));
        assertFalse(BootRecoveryPolicy.canRecoverAospSettingsRaster(29,true,"com.google.android.webview",version,false,true,false,true,settings,settings,5000));
        assertFalse(BootRecoveryPolicy.canRecoverAospSettingsRaster(29,true,provider,"120.0",false,true,false,true,settings,settings,5000));
        assertFalse(BootRecoveryPolicy.canRecoverAospSettingsRaster(29,true,provider,null,false,true,false,true,settings,settings,5000));
        assertFalse(BootRecoveryPolicy.canRecoverAospSettingsRaster(29,true,provider,version,true,true,false,true,settings,settings,5000));
        assertFalse(BootRecoveryPolicy.canRecoverAospSettingsRaster(29,true,provider,version,false,false,false,true,settings,settings,5000));
        assertFalse(BootRecoveryPolicy.canRecoverAospSettingsRaster(29,true,provider,version,false,true,true,true,settings,settings,5000));
        assertFalse(BootRecoveryPolicy.canRecoverAospSettingsRaster(29,true,provider,version,false,true,false,false,settings,settings,5000));
        assertFalse(BootRecoveryPolicy.canRecoverAospSettingsRaster(29,true,provider,version,false,true,false,true,settings,settings,40000));
        for (String other : new String[]{null,"https://localhost/#/","https://localhost/#/safe","https://localhost/#/gallery/1"})
            assertFalse(BootRecoveryPolicy.canRecoverAospSettingsRaster(29,true,provider,version,false,true,false,true,settings,other,5000));
        assertFalse(BootRecoveryPolicy.canRecoverAospSettingsRaster(29,true,provider,version,false,true,false,true,"https://localhost/#/",settings,5000));
    }

    @Test public void legacyRedrawIsOneShotCurrentForegroundAndNotARecoveryRestart() {
        String root = "https://localhost/#/";
        String settings = "https://localhost/#/settings";
        for (int sdk : new int[]{29,30}) {
            assertTrue(BootRecoveryPolicy.canRedrawLegacyUnpaintedWindow(sdk,true,false,true,false,true,root,5000));
            assertTrue(BootRecoveryPolicy.canRedrawLegacyUnpaintedWindow(sdk,true,false,true,false,true,settings,5000));
            assertFalse(BootRecoveryPolicy.canRedrawLegacyUnpaintedWindow(sdk,false,false,true,false,true,root,5000));
            assertFalse(BootRecoveryPolicy.canRedrawLegacyUnpaintedWindow(sdk,true,true,true,false,true,root,5000));
            assertFalse(BootRecoveryPolicy.canRedrawLegacyUnpaintedWindow(sdk,true,false,false,false,true,root,5000));
            assertFalse(BootRecoveryPolicy.canRedrawLegacyUnpaintedWindow(sdk,true,false,true,true,true,root,5000));
            assertFalse(BootRecoveryPolicy.canRedrawLegacyUnpaintedWindow(sdk,true,false,true,false,false,root,5000));
            assertFalse(BootRecoveryPolicy.canRedrawLegacyUnpaintedWindow(sdk,true,false,true,false,true,root,40000));
            for (String url : new String[]{null,"https://localhost/#/safe","https://localhost/#/gallery/1","https://other.example/"})
                assertFalse(BootRecoveryPolicy.canRedrawLegacyUnpaintedWindow(sdk,true,false,true,false,true,url,5000));
        }
        assertFalse(BootRecoveryPolicy.canRedrawLegacyUnpaintedWindow(33,true,false,true,false,true,root,5000));
    }

    @Test public void unpaintedAcceptedLayoutRecoveryRequiresUntouchedCurrentLocalStartup() {
        String root = "https://localhost/#/";
        assertTrue(BootRecoveryPolicy.canRecoverUnpaintedAcceptedLayout(false,false,false,true,true,root,5000));
        assertFalse(BootRecoveryPolicy.canRecoverUnpaintedAcceptedLayout(true,false,false,true,true,root,5000));
        assertFalse(BootRecoveryPolicy.canRecoverUnpaintedAcceptedLayout(false,true,false,true,true,root,5000));
        assertFalse(BootRecoveryPolicy.canRecoverUnpaintedAcceptedLayout(false,false,true,true,true,root,5000));
        assertFalse(BootRecoveryPolicy.canRecoverUnpaintedAcceptedLayout(false,false,false,false,true,root,5000));
        assertFalse(BootRecoveryPolicy.canRecoverUnpaintedAcceptedLayout(false,false,false,true,false,root,5000));
        assertFalse(BootRecoveryPolicy.canRecoverUnpaintedAcceptedLayout(false,false,false,true,true,root,45001));
        assertFalse(BootRecoveryPolicy.canRecoverUnpaintedAcceptedLayout(false,false,false,true,true,root,-1));
        assertFalse(BootRecoveryPolicy.canRecoverUnpaintedAcceptedLayout(false,false,false,true,true,"https://localhost/#/safe",5000));
    }

    @Test public void exhaustedRecoveryStillAllowsProbeButNeverAnotherAutomaticReplacement() {
        String root = "https://localhost/#/";
        assertTrue(BootRecoveryPolicy.canProbeUnpaintedAcceptedLayout(false,false,true,true,root,5000));
        assertFalse(BootRecoveryPolicy.canRecoverUnpaintedAcceptedLayout(true,false,false,true,true,root,5000));
        assertFalse(BootRecoveryPolicy.canProbeUnpaintedAcceptedLayout(true,false,true,true,root,5000));
        assertFalse(BootRecoveryPolicy.canProbeUnpaintedAcceptedLayout(false,true,true,true,root,5000));
        assertFalse(BootRecoveryPolicy.canProbeUnpaintedAcceptedLayout(false,false,false,true,root,5000));
        assertFalse(BootRecoveryPolicy.canProbeUnpaintedAcceptedLayout(false,false,true,false,root,5000));
        assertFalse(BootRecoveryPolicy.canProbeUnpaintedAcceptedLayout(false,false,true,true,"https://localhost/#/safe",5000));
        assertFalse(BootRecoveryPolicy.canProbeUnpaintedAcceptedLayout(false,false,true,true,root,45001));
        assertFalse(BootRecoveryPolicy.canProbeUnpaintedAcceptedLayout(false,false,true,true,root,-1));
    }

    @Test public void uniformFrameRecoveryCannotInterruptAnInteractiveOrNonHomeRoute() {
        String root = "https://localhost/#/";
        assertTrue(BootRecoveryPolicy.canActOnUniformStartupSample(false,false,true,true,root,5000));
        assertFalse(BootRecoveryPolicy.canActOnUniformStartupSample(false,true,true,true,root,5000));
        assertFalse(BootRecoveryPolicy.canActOnUniformStartupSample(true,false,true,true,root,5000));
        assertFalse(BootRecoveryPolicy.canActOnUniformStartupSample(false,false,false,true,root,5000));
        assertFalse(BootRecoveryPolicy.canActOnUniformStartupSample(false,false,true,false,root,5000));
        assertFalse(BootRecoveryPolicy.canActOnUniformStartupSample(false,false,true,true,root,45001));
        for (String url : new String[]{null, "https://localhost/#/safe", "https://localhost/#/settings",
                "https://localhost/#/gallery/1", "https://localhost/#/privacy"})
            assertFalse(BootRecoveryPolicy.canActOnUniformStartupSample(false,false,true,true,url,5000));
    }

    @Test public void initialNoLayoutRecoveryCannotReloadAnotherRouteOrInteractedDocument() {
        String root = "https://localhost/#/";
        assertTrue(BootRecoveryPolicy.canAutomaticallyRecoverInitialDocument(false,false,false,false,true,root));
        assertFalse(BootRecoveryPolicy.canAutomaticallyRecoverInitialDocument(false,false,false,true,true,root));
        assertFalse(BootRecoveryPolicy.canAutomaticallyRecoverInitialDocument(true,false,false,false,true,root));
        assertFalse(BootRecoveryPolicy.canAutomaticallyRecoverInitialDocument(false,true,false,false,true,root));
        assertFalse(BootRecoveryPolicy.canAutomaticallyRecoverInitialDocument(false,false,true,false,true,root));
        assertFalse(BootRecoveryPolicy.canAutomaticallyRecoverInitialDocument(false,false,false,false,false,root));
        for (String url : new String[]{"https://localhost/#/privacy","https://localhost/#/settings",
                "http://localhost/#/safe","https://localhost/#/gallery/1"}) {
            assertTrue(BootRecoveryPolicy.isLocalNonHomeDocument(url));
            assertFalse(BootRecoveryPolicy.canAutomaticallyRecoverInitialDocument(false,false,false,false,true,url));
        }
        for (String url : new String[]{null,root,"https://localhost/","http://localhost/#/",
                "https://other.example/"})
            assertFalse(BootRecoveryPolicy.isLocalNonHomeDocument(url));
    }

    @Test public void freshStartupReplacementNeverTouchesAWorkingOrPrivateRoute() {
        String root = "https://localhost/#/";
        assertTrue(BootRecoveryPolicy.canReplaceUnresponsiveStartup(false,false,false,true,root));
        assertTrue(BootRecoveryPolicy.canReplaceUnresponsiveStartup(false,false,false,true,"https://localhost/"));
        assertFalse(BootRecoveryPolicy.canReplaceUnresponsiveStartup(true,false,false,true,root));
        assertFalse(BootRecoveryPolicy.canReplaceUnresponsiveStartup(false,true,false,true,root));
        assertFalse(BootRecoveryPolicy.canReplaceUnresponsiveStartup(false,false,true,true,root));
        assertFalse(BootRecoveryPolicy.canReplaceUnresponsiveStartup(false,false,false,false,root));
        for (String url : new String[]{null, "https://localhost/#/safe", "https://localhost/#/privacy",
                "https://localhost/#/gallery/1", "https://localhost/?x=1", "https://other.example/"})
            assertFalse(BootRecoveryPolicy.canReplaceUnresponsiveStartup(false,false,false,true,url));
    }

    @Test public void rejectsPaintFromRetiredWindowOrFocus() {
        assertTrue(BootRecoveryPolicy.isCurrentPaintSample(4, 4, 360, 800, 360, 800, true, 8000));
        assertFalse(BootRecoveryPolicy.isCurrentPaintSample(4, 5, 360, 800, 360, 800, true, 8000));
        assertFalse(BootRecoveryPolicy.isCurrentPaintSample(4, 4, 360, 800, 800, 360, true, 8000));
        assertFalse(BootRecoveryPolicy.isCurrentPaintSample(4, 4, 360, 800, 360, 800, false, 8000));
    }

    @Test public void neverRecoversFromExpiredOrUnmeasurableSample() {
        assertTrue(BootRecoveryPolicy.isCurrentPaintSample(4, 4, 360, 800, 360, 800, true, 45000));
        assertFalse(BootRecoveryPolicy.isCurrentPaintSample(4, 4, 360, 800, 360, 800, true, 45001));
        assertFalse(BootRecoveryPolicy.isCurrentPaintSample(4, 4, 0, 800, 0, 800, true, 8000));
    }
    @Test public void retiredLayoutReceiptCannotCancelNewWindowRecovery() {
        assertTrue(BootRecoveryPolicy.isCurrentLayoutReceipt(4, 4, true));
        assertFalse(BootRecoveryPolicy.isCurrentLayoutReceipt(4, 5, true));
        assertFalse(BootRecoveryPolicy.isCurrentLayoutReceipt(4, 4, false));
    }
    @Test public void layoutReceiptRequiresActualForegroundFocus() {
        assertTrue(BootRecoveryPolicy.isCurrentFocusedLayoutReceipt(4, 4, true, true));
        assertFalse(BootRecoveryPolicy.isCurrentFocusedLayoutReceipt(4, 4, true, false));
        assertFalse(BootRecoveryPolicy.isCurrentFocusedLayoutReceipt(4, 4, false, true));
        assertFalse(BootRecoveryPolicy.isCurrentFocusedLayoutReceipt(4, 5, true, true));
    }
    @Test public void queuedLayoutAfterFocusRegainRequestsFreshInsetsNotInactiveRetry() {
        assertNull(BootRecoveryPolicy.layoutReceiptRejection(8, 8, true, true));
        assertEquals("LAYOUT_WINDOW_STALE", BootRecoveryPolicy.layoutReceiptRejection(7, 8, true, true));
        assertEquals("LAYOUT_WINDOW_INACTIVE", BootRecoveryPolicy.layoutReceiptRejection(7, 8, true, false));
        assertEquals("LAYOUT_WINDOW_INACTIVE", BootRecoveryPolicy.layoutReceiptRejection(8, 8, false, true));
    }
    @Test public void rejectsLayoutMeasuredBeforeNativeWindowReplacement() {
        assertTrue(BootRecoveryPolicy.isMeasuredWindowCurrent(8, 8));
        assertFalse(BootRecoveryPolicy.isMeasuredWindowCurrent(7, 8));
        assertFalse(BootRecoveryPolicy.isMeasuredWindowCurrent(9, 8));
        assertFalse(BootRecoveryPolicy.isMeasuredWindowCurrent(Double.NaN, 8));
        assertFalse(BootRecoveryPolicy.isMeasuredWindowCurrent(0, 0));
        assertFalse(BootRecoveryPolicy.isMeasuredWindowCurrent(8.5, 8));
    }
    @Test public void currentNegativeLayoutRetiresPaintRecoveryDespiteEarlierMount() {
        assertTrue(BootRecoveryPolicy.canSamplePaint(true, true));
        assertFalse(BootRecoveryPolicy.canSamplePaint(true, false));
        assertFalse(BootRecoveryPolicy.canSamplePaint(false, true));
    }
    @Test public void confirmedBlankRecoveryCannotBeDismissedByLateGeometry() {
        assertTrue(BootRecoveryPolicy.canAcceptLayoutDuringRecovery(false, false));
        assertFalse(BootRecoveryPolicy.canAcceptLayoutDuringRecovery(true, false));
        assertFalse(BootRecoveryPolicy.canAcceptLayoutDuringRecovery(false, true));
        assertFalse(BootRecoveryPolicy.canAcceptLayoutDuringRecovery(true, true));
    }
    @Test public void existingReloadGetsFreshPaintBudgetWithoutRevivingVerifiedStartup() {
        long initial = 1000L;
        long reload = 41000L;
        long renewed = BootRecoveryPolicy.nextPaintAttemptStart(initial, reload, false);
        assertEquals(reload, renewed);
        long receipt = 47000L;
        assertFalse(BootRecoveryPolicy.canSchedulePaint(true, false, false, receipt - initial));
        assertTrue(BootRecoveryPolicy.canSchedulePaint(true, false, false, receipt - renewed));
        assertTrue(BootRecoveryPolicy.isCurrentPaintSample(9, 9, 360, 800,
                360, 800, true, receipt - renewed));
        assertFalse(BootRecoveryPolicy.isCurrentPaintSample(8, 9, 360, 800,
                360, 800, true, receipt - renewed));
        assertEquals(initial, BootRecoveryPolicy.nextPaintAttemptStart(initial, reload, true));
        assertEquals(initial, BootRecoveryPolicy.nextPaintAttemptStart(initial, 999L, false));
    }
    @Test public void earliestPaintCheckCannotBePostponedByRepeatedGeometry() {
        assertTrue(BootRecoveryPolicy.canSchedulePaint(true, false, false, 1000));
        assertFalse(BootRecoveryPolicy.canSchedulePaint(true, false, true, 2000));
        assertFalse(BootRecoveryPolicy.canSchedulePaint(false, false, false, 2000));
        assertFalse(BootRecoveryPolicy.canSchedulePaint(true, true, false, 2000));
        assertFalse(BootRecoveryPolicy.canSchedulePaint(true, false, false, 40000));
        assertTrue(BootRecoveryPolicy.canSchedulePaint(true, false, false, 39999));
    }
    @Test public void unmeasurableFirstPaintGetsOneForegroundPrerequisiteRecheck() {
        assertTrue(BootRecoveryPolicy.canRetryPaintPrerequisites(false, true, false, true, 1000));
        assertTrue(BootRecoveryPolicy.canRetryPaintPrerequisites(false, true, false, true, 39999));
        assertFalse(BootRecoveryPolicy.canRetryPaintPrerequisites(true, true, false, true, 1000));
        assertFalse(BootRecoveryPolicy.canRetryPaintPrerequisites(false, false, false, true, 1000));
        assertFalse(BootRecoveryPolicy.canRetryPaintPrerequisites(false, true, true, true, 1000));
        assertFalse(BootRecoveryPolicy.canRetryPaintPrerequisites(false, true, false, false, 1000));
        assertFalse(BootRecoveryPolicy.canRetryPaintPrerequisites(false, true, false, true, -1));
        assertFalse(BootRecoveryPolicy.canRetryPaintPrerequisites(false, true, false, true, 40000));
    }
    @Test public void measuredMissingTabsCanBeConfirmedEvenAfterPrerequisiteRetry() {
        assertFalse(BootRecoveryPolicy.canRetryPaintPrerequisites(true, true, false, true, 5000));
        assertTrue(BootRecoveryPolicy.canConfirmMissingTabs(false, true, false, true, 5000));
        assertFalse(BootRecoveryPolicy.canConfirmMissingTabs(true, true, false, true, 5000));
        assertFalse(BootRecoveryPolicy.canConfirmMissingTabs(false, false, false, true, 5000));
        assertFalse(BootRecoveryPolicy.canConfirmMissingTabs(false, true, true, true, 5000));
        assertFalse(BootRecoveryPolicy.canConfirmMissingTabs(false, true, false, false, 5000));
        assertFalse(BootRecoveryPolicy.canConfirmMissingTabs(false, true, false, true, -1));
        assertFalse(BootRecoveryPolicy.canConfirmMissingTabs(false, true, false, true, 40000));
    }
    @Test public void negativePaintConfirmationRequiresMatchingActualGeometryAndGeneration() {
        assertTrue(BootRecoveryPolicy.sameNegativePaintEvidence(7, 7, "layout-a", "layout-a"));
        assertFalse(BootRecoveryPolicy.sameNegativePaintEvidence(-1, 7, null, "layout-a"));
        assertFalse(BootRecoveryPolicy.sameNegativePaintEvidence(7, 8, "layout-a", "layout-a"));
        assertFalse(BootRecoveryPolicy.sameNegativePaintEvidence(7, 7, "layout-a", "layout-b"));
        assertFalse(BootRecoveryPolicy.sameNegativePaintEvidence(7, 7, null, null));
        assertFalse(BootRecoveryPolicy.sameNegativePaintEvidence(-1, -1, "layout-a", "layout-a"));
    }

    @Test public void retriesOnlyOneTransientCopyWithinExistingStartupBudget() {
        assertTrue(BootRecoveryPolicy.canRetryPaintCopy(true, false, 39999));
        assertFalse(BootRecoveryPolicy.canRetryPaintCopy(true, true, 1000));
        assertFalse(BootRecoveryPolicy.canRetryPaintCopy(false, false, 1000));
        assertFalse(BootRecoveryPolicy.canRetryPaintCopy(true, false, 40000));
    }
    @Test public void nativeGeometryIndependentlyRejectsInvalidClaimedOk() {
        double[] good = {360,780,780,360,108,725,0,360,108,48,724,12,348,2};
        assertTrue(BootRecoveryPolicy.validGalleryGeometry(good, 3, true, false));
        assertFalse(BootRecoveryPolicy.validGalleryGeometry(good, 2, true, false));
        assertFalse(BootRecoveryPolicy.validGalleryGeometry(good, 3, false, false));
        assertFalse(BootRecoveryPolicy.validGalleryGeometry(good, 3, true, true));
        for (int field : new int[]{0,1,3,4,8,9}) {
            double[] bad = good.clone();
            bad[field] = 0;
            assertFalse(BootRecoveryPolicy.validGalleryGeometry(bad, 3, true, false));
        }
        for (int field = 0; field < good.length; field++) {
            double[] bad = good.clone();
            bad[field] = Double.NaN;
            assertFalse(BootRecoveryPolicy.validGalleryGeometry(bad, 3, true, false));
        }
        double[] overlaps = good.clone();
        overlaps[10] = 744;
        assertFalse(BootRecoveryPolicy.validGalleryGeometry(overlaps, 3, true, false));
        overlaps = good.clone();
        overlaps[11] = -4;
        assertFalse(BootRecoveryPolicy.validGalleryGeometry(overlaps, 3, true, false));
        overlaps = good.clone();
        overlaps[13] = -4;
        assertFalse(BootRecoveryPolicy.validGalleryGeometry(overlaps, 3, true, false));
    }
    @Test public void impossibleNavigationBoundsCannotCertifyLayout() {
        double[] good = {360,780,780,360,108,725,0,360,108,48,724,12,348,2};
        int[] fields = {3,4,5,6,7,10,11};
        double[] invalid = {900,900,900,-20,900,100,350};
        for (int i = 0; i < fields.length; i++) {
            double[] bad = good.clone();
            bad[fields[i]] = invalid[i];
            assertFalse(BootRecoveryPolicy.validGalleryGeometry(bad, 3, true, false));
        }
    }
    @Test public void systemOperationsRequireBothCurrentForegroundAndWindow() {
        assertTrue(BootRecoveryPolicy.isCurrentSystemWindow(3, 3, 6, 6, true));
        assertFalse(BootRecoveryPolicy.isCurrentSystemWindow(3, 4, 6, 6, true));
        assertFalse(BootRecoveryPolicy.isCurrentSystemWindow(3, 3, 6, 7, true));
        assertFalse(BootRecoveryPolicy.isCurrentSystemWindow(3, 3, 6, 6, false));
    }
    @Test public void equalInsetsAreDeduplicatedOnlyWithinTheSameWindow() {
        assertTrue(BootRecoveryPolicy.shouldPublishInsets("24:32", null, 4, 4));
        assertFalse(BootRecoveryPolicy.shouldPublishInsets("24:32", "24:32", 4, 4));
        assertTrue(BootRecoveryPolicy.shouldPublishInsets("24:32", "24:32", 5, 4));
        assertTrue(BootRecoveryPolicy.shouldPublishInsets("24:18", "24:32", 4, 4));
    }
    @Test public void invalidPaintSampleDoesNotRetireLaterSameWindowLayout() {
        long window = 4, oldPaint = 7, currentPaint = 8;
        assertTrue(BootRecoveryPolicy.isCurrentLayoutReceipt(window, window, true));
        assertFalse(BootRecoveryPolicy.isCurrentPaintSample(oldPaint, currentPaint,
                360, 780, 360, 780, true, 8000));
        assertFalse(BootRecoveryPolicy.isCurrentLayoutReceipt(window, window + 1, true));
    }
}
