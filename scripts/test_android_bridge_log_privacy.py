import tempfile
import unittest
from pathlib import Path
from check_bridge_log_privacy import sanitize_text, sanitize_directory

class BridgeLogPrivacyTest(unittest.TestCase):
    def test_both_logcat_formats_remove_payload_without_removing_boot_evidence(self):
        text = ('12-12 02:01:25.610  3540 3663 V Capacitor: callback: 1, methodData: {"name":"private.jpg","base64":"secret"}\n'
                '12-12 02:01:25.610 V/Capacitor( 3540): callback: 1, methodData: {"name":"private.jpg"}\n'
                '12-12 02:01:25.610 D/Capacitor( 3540): Sending plugin error: {"error":"secret"}\n'
                '12-12 02:01:25.610 I/Capacitor/Console( 3540): [NovaBoot] route-visible\n'
                '12-12 02:01:25.610 I/NovaGalleryBoot( 3540): First gallery compositor frame confirmed\n')
        clean, count = sanitize_text(text)
        self.assertEqual(count, 3)
        self.assertNotIn("private.jpg", clean)
        self.assertNotIn("secret", clean)
        self.assertIn("[NovaBoot] route-visible", clean)
        self.assertIn("First gallery compositor frame confirmed", clean)
        self.assertEqual(sanitize_text(clean), (clean, 0))

    def test_redacted_bridge_dispatch_and_error_markers_remain_available(self):
        text = ('V/Capacitor( 1): callback: 1, pluginId: SecureVault, methodName: restoreFile\n'
                'D/Capacitor( 1): Sending plugin error (payload withheld)\n'
                'E/Capacitor( 1): JavaScript Error (payload withheld)\n')
        self.assertEqual(sanitize_text(text), (text, 0))

    def test_failure_archives_and_root_log_are_sanitized(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            nested = root / "instrumentation-classes"
            nested.mkdir()
            for path in (root / "logcat.txt", nested / "case-failure-logcat.txt", root / "boot-errors.txt"):
                path.write_text('V/Capacitor( 1): methodData: {"base64":"secret"}\n')
            (root / "result.txt").write_text("PASS")
            self.assertEqual(sanitize_directory(root), (3, 3))
            self.assertEqual(sanitize_directory(root), (3, 0))
            self.assertEqual((root / "result.txt").read_text(), "PASS")

if __name__ == "__main__":
    unittest.main()
