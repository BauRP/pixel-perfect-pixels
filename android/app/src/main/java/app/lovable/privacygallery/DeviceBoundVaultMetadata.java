package app.lovable.privacygallery;

import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;

import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.Key;
import java.security.KeyStore;
import java.util.Arrays;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/** Encrypt only small PIN-derived key metadata, never media or plaintext PIN.
 * AndroidKeyStore owns the AES key; unseal cannot create or replace a key. */
final class DeviceBoundVaultMetadata {
    static final String ALIAS = "nova.gallery.safe.metadata.v1";
    private static final byte[] AAD =
            "Nova Gallery Safe metadata android-keystore-v1".getBytes(StandardCharsets.UTF_8);
    private static final int MAX_BYTES = 4096;
    private static final Object KEY_LOCK = new Object();
    private final String alias;

    DeviceBoundVaultMetadata(String alias) { this.alias = alias; }

    static final class Envelope {
        final String iv;
        final String ciphertext;
        Envelope(String iv, String ciphertext) { this.iv = iv; this.ciphertext = ciphertext; }
    }

    private SecretKey key(boolean create) throws Exception {
        synchronized (KEY_LOCK) {
            KeyStore store = KeyStore.getInstance("AndroidKeyStore");
            store.load(null);
            if (store.containsAlias(alias)) {
                Key existing = store.getKey(alias, null);
                if (!(existing instanceof SecretKey))
                    throw new GeneralSecurityException("Protected Safe key unavailable");
                return (SecretKey) existing;
            }
            if (!create) throw new GeneralSecurityException("Protected Safe key unavailable");
            KeyGenerator generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
            generator.init(new KeyGenParameterSpec.Builder(alias,
                    KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                    .setKeySize(256)
                    .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                    .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                    .setRandomizedEncryptionRequired(true)
                    .build());
            return generator.generateKey();
        }
    }

    Envelope seal(String metadata) throws Exception {
        if (metadata == null || metadata.isEmpty() || metadata.length() > MAX_BYTES)
            throw new GeneralSecurityException("Invalid Safe metadata");
        byte[] clear = metadata.getBytes(StandardCharsets.UTF_8);
        try {
            if (clear.length > MAX_BYTES) throw new GeneralSecurityException("Invalid Safe metadata");
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.ENCRYPT_MODE, key(true));
            cipher.updateAAD(AAD);
            byte[] iv = cipher.getIV();
            if (iv == null || iv.length != 12) throw new GeneralSecurityException("Invalid Safe nonce");
            return new Envelope(Base64.encodeToString(iv, Base64.NO_WRAP),
                    Base64.encodeToString(cipher.doFinal(clear), Base64.NO_WRAP));
        } finally { Arrays.fill(clear, (byte) 0); }
    }

    String unseal(String ivText, String ciphertextText) throws Exception {
        if (ivText == null || ivText.length() != 16 || ciphertextText == null ||
                ciphertextText.length() < 24 || ciphertextText.length() > 8192)
            throw new GeneralSecurityException("Invalid protected Safe metadata");
        byte[] iv = Base64.decode(ivText, Base64.NO_WRAP);
        byte[] encrypted = Base64.decode(ciphertextText, Base64.NO_WRAP);
        if (iv.length != 12 || encrypted.length <= 16 || encrypted.length > MAX_BYTES + 16 ||
                !Base64.encodeToString(iv, Base64.NO_WRAP).equals(ivText) ||
                !Base64.encodeToString(encrypted, Base64.NO_WRAP).equals(ciphertextText))
            throw new GeneralSecurityException("Invalid protected Safe metadata");
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.DECRYPT_MODE, key(false), new GCMParameterSpec(128, iv));
        cipher.updateAAD(AAD);
        byte[] clear = cipher.doFinal(encrypted);
        try { return new String(clear, StandardCharsets.UTF_8); }
        finally { Arrays.fill(clear, (byte) 0); }
    }
}
