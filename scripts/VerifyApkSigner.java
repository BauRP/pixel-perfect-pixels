import com.android.apksig.ApkVerifier;
import java.io.File;
import java.security.MessageDigest;
import java.security.cert.X509Certificate;
import java.util.HexFormat;
import java.util.List;

/** CI-only machine-readable signing identity, using the official SDK verifier.
 * No change to signing keys or Android app code. Java 21 is already installed.
 */
public class VerifyApkSigner {
    public static void main(String[] args) throws Exception {
        if (args.length != 1) throw new IllegalArgumentException("Expected one APK");
        ApkVerifier.Result result = new ApkVerifier.Builder(new File(args[0]))
                .build().verify();
        if (!result.isVerified()) {
            throw new IllegalStateException("APK signature verification failed: " + result.getErrors());
        }
        List<X509Certificate> certificates = result.getSignerCertificates();
        if (certificates.size() != 1) {
            throw new IllegalStateException("Expected one verified APK signer, found " + certificates.size());
        }
        byte[] digest = MessageDigest.getInstance("SHA-256")
                .digest(certificates.get(0).getEncoded());
        System.out.println(HexFormat.of().formatHex(digest));
    }
}
