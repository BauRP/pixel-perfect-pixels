import java.io.File;
import java.io.InputStream;
import java.security.CodeSigner;
import java.security.MessageDigest;
import java.util.HashSet;
import java.util.HexFormat;
import java.util.Locale;
import java.util.Set;
import java.util.jar.JarEntry;
import java.util.jar.JarFile;

/** Verify all AAB payload entries against the independently verified APK signer. */
public class VerifyBundleSigner {
    private static boolean signatureMetadata(String name) {
        String upper = name.toUpperCase(Locale.ROOT);
        if (!upper.startsWith("META-INF/")) return false;
        String leaf = upper.substring("META-INF/".length());
        return !leaf.contains("/") && (leaf.equals("MANIFEST.MF") || leaf.endsWith(".SF")
                || leaf.endsWith(".RSA") || leaf.endsWith(".DSA") || leaf.endsWith(".EC")
                || leaf.startsWith("SIG-"));
    }

    public static void main(String[] args) throws Exception {
        if (args.length != 2 || !args[1].matches("[0-9a-f]{64}"))
            throw new IllegalArgumentException("Expected AAB and verified APK signer SHA-256");
        Set<String> names = new HashSet<>();
        boolean baseManifest = false;
        byte[] buffer = new byte[64 * 1024];
        try (JarFile bundle = new JarFile(new File(args[0]), true)) {
            var entries = bundle.entries();
            while (entries.hasMoreElements()) {
                JarEntry entry = entries.nextElement();
                String name = entry.getName();
                if (!names.add(name)) throw new SecurityException("Duplicate bundle entry");
                if (entry.isDirectory() || signatureMetadata(name)) continue;
                // JAR signature verification is lazy; consume the entire entry.
                try (InputStream input = bundle.getInputStream(entry)) {
                    while (input.read(buffer) != -1) { /* verify all bytes */ }
                }
                CodeSigner[] signers = entry.getCodeSigners();
                if (signers == null || signers.length != 1)
                    throw new SecurityException("Unsigned or multiply signed bundle payload");
                var cert = signers[0].getSignerCertPath().getCertificates().get(0);
                String digest = HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256")
                        .digest(cert.getEncoded()));
                if (!digest.equals(args[1])) throw new SecurityException("APK/AAB signing identity mismatch");
                if (name.equals("base/manifest/AndroidManifest.xml")) baseManifest = true;
            }
        }
        if (!baseManifest) throw new SecurityException("Missing signed base manifest");
        System.out.println("Verified AAB payload and matching APK signer");
    }
}
