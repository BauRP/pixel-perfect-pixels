package app.lovable.privacygallery;

import androidx.test.ext.junit.runners.AndroidJUnit4;
import org.junit.Test;
import org.junit.runner.RunWith;

import java.security.KeyStore;
import java.util.UUID;
import android.util.Base64;

import static org.junit.Assert.*;

@RunWith(AndroidJUnit4.class)
public final class DeviceBoundVaultMetadataTest {
    @Test
    public void nativeKeystoreRoundTripRejectsTamperingAndMissingKeys() throws Exception {
        String alias = "nova.ci.metadata." + UUID.randomUUID();
        KeyStore store = KeyStore.getInstance("AndroidKeyStore");
        store.load(null);
        try {
            DeviceBoundVaultMetadata first = new DeviceBoundVaultMetadata(alias);
            String metadata = "{\"fixture\":\"non-personal key record\"}";
            DeviceBoundVaultMetadata.Envelope a = first.seal(metadata);
            DeviceBoundVaultMetadata.Envelope b = first.seal(metadata);
            assertNotEquals(a.iv, b.iv);
            assertEquals(metadata, new DeviceBoundVaultMetadata(alias).unseal(a.iv, a.ciphertext));
            byte[] changed = Base64.decode(a.ciphertext, Base64.NO_WRAP);
            changed[0] ^= 1;
            try {
                first.unseal(a.iv, Base64.encodeToString(changed, Base64.NO_WRAP));
                fail("Tampered metadata accepted");
            } catch (java.security.GeneralSecurityException expected) { /* required */ }
            assertNull("AndroidKeyStore key must not be exportable", store.getKey(alias, null).getEncoded());
            store.deleteEntry(alias);
            try {
                first.unseal(a.iv, a.ciphertext);
                fail("Missing key accepted");
            } catch (java.security.GeneralSecurityException expected) { /* required */ }
            assertFalse("Unseal must never regenerate a missing key", store.containsAlias(alias));
        } finally { if (store.containsAlias(alias)) store.deleteEntry(alias); }
    }
}
