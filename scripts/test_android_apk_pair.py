import json
from pathlib import Path
import subprocess
import tempfile
import unittest
from unittest.mock import patch

from android_apk_pair import (APK_NAMES, MANIFEST, inspect_pair,
                              signing_certificate, verify_manifest, write_manifest)

ENV = {"GITHUB_SHA": "a" * 40, "GITHUB_RUN_ID": "1234",
       "GITHUB_REPOSITORY": "BauRP/pixel-perfect-pixels"}


class AndroidApkPairTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.directory = Path(self.tmp.name)
        for name in APK_NAMES:
            (self.directory / name).write_bytes(name.encode())
        write_manifest(self.directory, 36, ENV, "b" * 64)

    def test_exact_pair_and_variant(self):
        result = verify_manifest(self.directory, 36, ENV)
        self.assertEqual(result["source_sha"], ENV["GITHUB_SHA"])
        self.assertEqual(set(result["apk_sha256"]), set(APK_NAMES))
        self.assertEqual(result["signing_cert_sha256"], "b" * 64)

    def test_rejects_wrong_source_run_repository_and_sdk(self):
        for key, value in (("GITHUB_SHA", "c" * 40),
                           ("GITHUB_RUN_ID", "1235"),
                           ("GITHUB_REPOSITORY", "other/repo")):
            with self.subTest(key=key), self.assertRaises(ValueError):
                verify_manifest(self.directory, 36, {**ENV, key: value})
        with self.assertRaises(ValueError):
            verify_manifest(self.directory, 37, ENV)

    def test_rejects_corrupt_missing_or_swapped_pair(self):
        for name in APK_NAMES:
            path = self.directory / name
            original = path.read_bytes()
            for bad in (b"", b"tampered"):
                path.write_bytes(bad)
                with self.assertRaises(ValueError):
                    verify_manifest(self.directory, 36, ENV)
            path.unlink()
            with self.assertRaises(ValueError):
                verify_manifest(self.directory, 36, ENV)
            path.write_bytes(original)
        first, second = [self.directory / name for name in APK_NAMES]
        a, b = first.read_bytes(), second.read_bytes()
        first.write_bytes(b)
        second.write_bytes(a)
        with self.assertRaises(ValueError):
            verify_manifest(self.directory, 36, ENV)

    def test_rejects_malformed_provenance(self):
        path = self.directory / MANIFEST
        original = json.loads(path.read_text())
        for key, bad in (("signing_cert_sha256", ""),
                         ("variant", "release"),
                         ("schema", True), ("apk_sha256", {})):
            path.write_text(json.dumps({**original, key: bad}))
            with self.assertRaises(ValueError):
                verify_manifest(self.directory, 36, ENV)
        path.unlink()
        with self.assertRaises(FileNotFoundError):
            verify_manifest(self.directory, 36, ENV)

    def test_real_build_tools_37_min_sdk_spelling(self):
        # Captured fields from API37 run 266's android37-apk-badging.txt.
        badging = ("package: name='app.lovable.privacygallery' compileSdkVersion='37'\n"
                   "minSdkVersion:'24'\ntargetSdkVersion:'37'\napplication-debuggable\n")
        cert = "b" * 64 + "\n"
        with patch("android_apk_pair.subprocess.check_output",
                   side_effect=[badging, cert, cert]):
            self.assertEqual(inspect_pair(self.directory, 37, Path("/tools")), "b" * 64)
        for invalid in (badging.replace("minSdkVersion:'24'", "minSdkVersion:'25'"),
                        badging.replace("minSdkVersion:'24'\n", ""),
                        badging + "sdkVersion:'24'\n",
                        badging + "targetSdkVersion:'36'\n",
                        badging.replace("targetSdkVersion:'37'", "targetSdkVersion:'36'")):
            with self.subTest(invalid=invalid), self.assertRaises(ValueError):
                with patch("android_apk_pair.subprocess.check_output", return_value=invalid) as command:
                    inspect_pair(self.directory, 37, Path("/tools"))
                self.assertEqual(command.call_count, 1)

    def test_certificate_verification_requires_one_machine_readable_digest(self):
        apk = self.directory / APK_NAMES[0]
        tools = Path("/sdk/build-tools/37.0.0")
        with patch("android_apk_pair.subprocess.check_output", return_value="b" * 64 + "\n") as command:
            self.assertEqual(signing_certificate(apk, tools), "b" * 64)
            args = command.call_args.args[0]
            self.assertEqual(args[:3], ["java", "--class-path", str(tools / "lib/apksigner.jar")])
            self.assertTrue(args[3].endswith("/VerifyApkSigner.java"))
            self.assertEqual(args[4], str(apk))
        for invalid in ("", "warning\n" + "b" * 64, "b" * 64 + "\n" + "c" * 64):
            with self.subTest(invalid=invalid), self.assertRaises(ValueError):
                with patch("android_apk_pair.subprocess.check_output", return_value=invalid):
                    signing_certificate(apk, tools)
        with patch("android_apk_pair.subprocess.check_output",
                   side_effect=subprocess.CalledProcessError(1, "java")):
            with self.assertRaises(subprocess.CalledProcessError):
                signing_certificate(apk, tools)

    def test_producer_checks_actual_sdk_and_matching_signatures(self):
        badging = "sdkVersion:'24'\ntargetSdkVersion:'36'\n"
        cert = "b" * 64 + "\n"
        with patch("android_apk_pair.subprocess.check_output",
                   side_effect=[badging, cert, cert]):
            self.assertEqual(inspect_pair(self.directory, 36, Path("/tools")), "b" * 64)
        with patch("android_apk_pair.subprocess.check_output",
                   side_effect=[badging, cert, cert.replace("b" * 64, "c" * 64)]):
            with self.assertRaises(ValueError):
                inspect_pair(self.directory, 36, Path("/tools"))
        with patch("android_apk_pair.subprocess.check_output", return_value=badging):
            with self.assertRaises(ValueError):
                inspect_pair(self.directory, 37, Path("/tools"))


if __name__ == "__main__":
    unittest.main()
