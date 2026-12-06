package app.lovable.privacygallery;

import androidx.test.ext.junit.runners.AndroidJUnit4;
import org.junit.Test;
import org.junit.runner.RunWith;
import static org.junit.Assert.*;

@RunWith(AndroidJUnit4.class)
public class MediaAccessPolicyTest {
    @Test public void distinguishesLegacyFullAndModernPartialGrantCombinations() {
        assertEquals("granted", MediaAccessPolicy.grantedState(MediaAccessPolicy.LEGACY));
        assertEquals("granted", MediaAccessPolicy.grantedState(
                MediaAccessPolicy.IMAGES | MediaAccessPolicy.VIDEOS));
        assertEquals("granted", MediaAccessPolicy.grantedState(
                MediaAccessPolicy.IMAGES | MediaAccessPolicy.VIDEOS | MediaAccessPolicy.SELECTED));
        for (int bits : new int[]{MediaAccessPolicy.IMAGES, MediaAccessPolicy.VIDEOS,
                MediaAccessPolicy.SELECTED, MediaAccessPolicy.IMAGES | MediaAccessPolicy.SELECTED})
            assertEquals("partial", MediaAccessPolicy.grantedState(bits));
        assertNull(MediaAccessPolicy.grantedState(0));
        assertEquals("granted", MediaAccessPolicy.grantedState(MediaAccessPolicy.ALL_FILES));
    }

    @Test public void backgroundAndReselectionEpochCannotPublishOldMedia() {
        int selected = MediaAccessPolicy.SELECTED;
        assertFalse(MediaAccessPolicy.isSameAccess(selected, 8, selected, 8, false, false));
        assertFalse(MediaAccessPolicy.isSameAccess(selected, 8, selected, 10, false, true));
        assertTrue(MediaAccessPolicy.isSameAccess(selected, 10, selected, 10, false, true));
    }

    @Test public void delayedPermissionDialogCannotOutliveItsOriginalActivityEpoch() {
        int selected = MediaAccessPolicy.SELECTED;
        assertTrue(MediaPermissionDialogPolicy.canLaunchUnderOriginalAccess(0, 4, 0, 4, false, true));
        assertTrue(MediaPermissionDialogPolicy.canLaunchUnderOriginalAccess(selected, 4, selected, 4, false, true));
        assertFalse(MediaPermissionDialogPolicy.canLaunchUnderOriginalAccess(0, 4, 0, 5, false, true));
        assertFalse(MediaPermissionDialogPolicy.canLaunchUnderOriginalAccess(0, 4, selected, 4, false, true));
        assertFalse(MediaPermissionDialogPolicy.canLaunchUnderOriginalAccess(0, 4, 0, 4, true, true));
        assertFalse(MediaPermissionDialogPolicy.canLaunchUnderOriginalAccess(0, 4, 0, 4, false, false));
    }

    @Test public void delayedScanAndThumbnailCannotBorrowNewGrantAtWorkerStart() {
        int selected = MediaAccessPolicy.SELECTED;
        int full = MediaAccessPolicy.IMAGES | MediaAccessPolicy.VIDEOS;
        assertTrue(MediaAccessPolicy.canReadPublicMedia(selected, 7, selected, 7, false, true));
        assertTrue(MediaAccessPolicy.canReadPublicMedia(full, 7, full, 7, false, true));
        assertFalse(MediaAccessPolicy.canReadPublicMedia(selected, 7, full, 7, false, true));
        assertFalse(MediaAccessPolicy.canReadPublicMedia(full, 7, full, 9, false, true));
        assertFalse(MediaAccessPolicy.canReadPublicMedia(full, 7, full, 7, true, true));
        assertFalse(MediaAccessPolicy.canReadPublicMedia(full, 7, full, 7, false, false));
        assertFalse(MediaAccessPolicy.canReadPublicMedia(0, 7, 0, 7, false, true));
    }

    @Test public void publicShareCannotOutliveItsOriginalGrantOrForeground() {
        int selected = MediaAccessPolicy.SELECTED;
        int full = MediaAccessPolicy.IMAGES | MediaAccessPolicy.VIDEOS;
        assertTrue(SecureVaultPlugin.canSharePublicSelection(selected, 2, selected, 2, false, true));
        assertTrue(SecureVaultPlugin.canSharePublicSelection(full, 2, full, 2, false, true));
        assertFalse(SecureVaultPlugin.canSharePublicSelection(selected, 2, full, 2, false, true));
        assertFalse(SecureVaultPlugin.canSharePublicSelection(full, 2, full, 3, false, true));
        assertFalse(SecureVaultPlugin.canSharePublicSelection(full, 2, full, 2, true, true));
        assertFalse(SecureVaultPlugin.canSharePublicSelection(full, 2, full, 2, false, false));
        assertFalse(SecureVaultPlugin.canSharePublicSelection(0, 2, 0, 2, false, true));
    }

    @Test public void destructiveSelectionExpiresOnPermissionOrLifecycleChange() {
        int partial = MediaAccessPolicy.SELECTED;
        assertTrue(MediaAccessPolicy.canUseDeletionSelection(partial, 2, partial, 2, false, true));
        assertFalse(MediaAccessPolicy.canUseDeletionSelection(partial, 2, partial, 3, false, true));
        assertFalse(MediaAccessPolicy.canUseDeletionSelection(partial, 2, partial, 2, true, true));
        assertFalse(MediaAccessPolicy.canUseDeletionSelection(partial, 2, partial, 2, false, false));
        assertFalse(MediaAccessPolicy.canUseDeletionSelection(partial, 2, MediaAccessPolicy.IMAGES, 2, false, true));
        assertFalse(MediaAccessPolicy.canUseDeletionSelection(0, 2, 0, 2, false, true));
    }

    @Test public void confirmationCannotBorrowAChangedReadGrant() {
        int full = MediaAccessPolicy.IMAGES | MediaAccessPolicy.VIDEOS;
        assertTrue(MediaAccessPolicy.canVerifyConfirmedDeletion(full, full, false));
        assertTrue(MediaAccessPolicy.canVerifyConfirmedDeletion(null, full, false));
        assertFalse(MediaAccessPolicy.canVerifyConfirmedDeletion(full, full, true));
        assertFalse(MediaAccessPolicy.canVerifyConfirmedDeletion(full, MediaAccessPolicy.SELECTED, false));
        assertFalse(MediaAccessPolicy.canVerifyConfirmedDeletion(MediaAccessPolicy.SELECTED, full, false));
        assertFalse(MediaAccessPolicy.canVerifyConfirmedDeletion(full, full | MediaAccessPolicy.ALL_FILES, false));
        assertFalse(MediaAccessPolicy.canVerifyConfirmedDeletion(null, 0, false));
    }

    @Test public void android10ApprovedRowAbsenceCannotBorrowAnotherFullGrant() {
        int legacy = MediaAccessPolicy.LEGACY;
        assertTrue(MediaAccessPolicy.canVerifyConfirmedDeletion(legacy, legacy, false));
        assertFalse(MediaAccessPolicy.canVerifyConfirmedDeletion(legacy,
                legacy | MediaAccessPolicy.ALL_FILES, false));
        assertFalse(MediaAccessPolicy.canVerifyConfirmedDeletion(legacy, 0, false));
        assertFalse(MediaAccessPolicy.canVerifyConfirmedDeletion(legacy, legacy, true));
    }

    @Test public void deletionAbsenceRequiresUnchangedFullAccess() {
        int full = MediaAccessPolicy.IMAGES | MediaAccessPolicy.VIDEOS;
        assertTrue(MediaAccessPolicy.canConfirmAbsence(full, 3, full, 3, false));
        assertFalse(MediaAccessPolicy.canConfirmAbsence(full, 3, full, 4, false));
        assertFalse(MediaAccessPolicy.canConfirmAbsence(full, 3, full, 3, true));
        assertFalse(MediaAccessPolicy.canConfirmAbsence(full, 3, MediaAccessPolicy.SELECTED, 3, false));
        assertFalse(MediaAccessPolicy.canConfirmAbsence(MediaAccessPolicy.SELECTED, 3,
                MediaAccessPolicy.SELECTED, 3, false));
        assertFalse(MediaAccessPolicy.canConfirmAbsence(full, 3,
                full | MediaAccessPolicy.ALL_FILES, 3, false));
    }

    @Test public void identicalPartialLabelsDoNotAuthorizeOldScanOrThumbnail() {
        assertFalse(MediaAccessPolicy.isSameAccess(MediaAccessPolicy.IMAGES, 4,
                MediaAccessPolicy.VIDEOS, 4, false));
        assertFalse(MediaAccessPolicy.isSameAccess(
                MediaAccessPolicy.IMAGES | MediaAccessPolicy.SELECTED, 4,
                MediaAccessPolicy.SELECTED, 4, false));
        assertFalse(MediaAccessPolicy.isSameAccess(MediaAccessPolicy.SELECTED, 4,
                MediaAccessPolicy.SELECTED, 5, false));
        assertFalse(MediaAccessPolicy.isSameAccess(MediaAccessPolicy.SELECTED, 4,
                MediaAccessPolicy.SELECTED, 4, true));
        assertTrue(MediaAccessPolicy.isSameAccess(MediaAccessPolicy.SELECTED, 4,
                MediaAccessPolicy.SELECTED, 4, false));
    }
    @Test public void interruptedScanNeverPublishesPartialIndexAfterGrantReturns() {
        assertTrue(MediaAccessPolicy.canPublishCompletedScan(false, true, true));
        assertFalse(MediaAccessPolicy.canPublishCompletedScan(true, true, true));
        assertFalse(MediaAccessPolicy.canPublishCompletedScan(false, false, true));
        assertFalse(MediaAccessPolicy.canPublishCompletedScan(false, true, false));
    }
    @Test public void zeroRowDirectDeletionCannotBorrowNewAccessAfterProviderCall() {
        int full = MediaAccessPolicy.IMAGES | MediaAccessPolicy.VIDEOS;
        assertTrue(MediaAccessPolicy.canVerifyDirectAbsence(full, 7, full, 7, false, true));
        assertFalse(MediaAccessPolicy.canVerifyDirectAbsence(full, 7, full, 8, false, true));
        assertFalse(MediaAccessPolicy.canVerifyDirectAbsence(full, 7, full, 7, false, false));
        assertFalse(MediaAccessPolicy.canVerifyDirectAbsence(full, 7, full, 7, true, true));
        assertFalse(MediaAccessPolicy.canVerifyDirectAbsence(MediaAccessPolicy.SELECTED, 7, full, 7, false, true));
        assertFalse(MediaAccessPolicy.canVerifyDirectAbsence(MediaAccessPolicy.SELECTED, 7,
                MediaAccessPolicy.SELECTED, 7, false, true));
    }
}
