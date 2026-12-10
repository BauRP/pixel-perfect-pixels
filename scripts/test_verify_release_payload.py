import json
from pathlib import Path
import tempfile
import unittest
import warnings
from zipfile import ZipFile
from verify_release_payload import verify_payload, REQUIRED_NATIVE_PLUGINS


class ReleasePayloadTest(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.apk = Path(self.temp.name) / "test.apk"
        self.aab = Path(self.temp.name) / "test.aab"
        self.config = {"appId": "app.lovable.privacygallery", "server": {"androidScheme": "https"},
                       "plugins": {"SystemBars": {"insetsHandling": "disable"}}}
        self.html = (b'<html><script data-nova-boot-error="1">/* recovery */</script><div id="root"></div>'
                     b'<script src="./assets/nova-core-polyfills.js"></script>'
                     b'<script type="module" src="./assets/app.js"></script></html>')
        self.assets = {"public/index.html": self.html, "public/assets/app.js": b"console.log(1)",
                       "public/assets/nova-core-polyfills.js": b"/* local polyfills */",
                       "capacitor.config.json": json.dumps(self.config).encode(),
                       "capacitor.plugins.json": json.dumps([{"pkg": pkg, "classpath": cls}
                           for pkg, cls in sorted(REQUIRED_NATIVE_PLUGINS)]).encode()}

    def write(self, path, prefix, assets):
        with ZipFile(path, "w") as archive:
            for name, body in assets.items():
                archive.writestr(prefix + name, body)

    def pair(self, assets=None, other=None):
        self.write(self.apk, "assets/", self.assets if assets is None else assets)
        self.write(self.aab, "base/assets/", self.assets if other is None else other)

    def test_matching_payload_and_stable_digest(self):
        self.pair()
        count, digest = verify_payload(self.apk, self.aab)
        self.assertEqual(count, 5)
        self.assertRegex(digest, r"^[0-9a-f]{64}$")
        self.pair(other=dict(reversed(list(self.assets.items()))))
        self.assertEqual(verify_payload(self.apk, self.aab), (count, digest))

    def test_missing_and_changed_assets(self):
        self.pair(other={**self.assets, "public/assets/app.js": b"console.log(2)"})
        with self.assertRaisesRegex(ValueError, "bytes differ"):
            verify_payload(self.apk, self.aab)
        self.pair(other={**self.assets, "public/extra.js": b"extra"})
        with self.assertRaisesRegex(ValueError, "sets differ"):
            verify_payload(self.apk, self.aab)
        missing = {k: v for k, v in self.assets.items() if k != "public/index.html"}
        self.pair(missing, missing)
        with self.assertRaisesRegex(ValueError, "Missing or empty"):
            verify_payload(self.apk, self.aab)

    def test_remote_origin_and_wrong_insets_policy_are_rejected_even_when_equal(self):
        for config in ({**self.config, "server": {"androidScheme": "https", "url": "https://example.com"}},
                       {**self.config, "plugins": {"SystemBars": {"insetsHandling": "css"}}}):
            with self.subTest(config=config):
                changed = {**self.assets, "capacitor.config.json": json.dumps(config).encode()}
                self.pair(changed, changed)
                with self.assertRaises(ValueError):
                    verify_payload(self.apk, self.aab)

    def test_localhost_origin_and_navigation_policy_cannot_be_overridden(self):
        for override in ({"hostname": "external.example"}, {"cleartext": True},
                         {"allowNavigation": ["external.example"]}):
            with self.subTest(override=override):
                config = {**self.config, "server": {**self.config["server"], **override}}
                changed = {**self.assets, "capacitor.config.json": json.dumps(config).encode()}
                self.pair(changed, changed)
                with self.assertRaisesRegex(ValueError, "offline HTTPS localhost"):
                    verify_payload(self.apk, self.aab)
        config = {**self.config, "android": {"allowMixedContent": True}}
        changed = {**self.assets, "capacitor.config.json": json.dumps(config).encode()}
        self.pair(changed, changed)
        with self.assertRaisesRegex(ValueError, "mixed content"):
            verify_payload(self.apk, self.aab)
        config = {**self.config, "server": {**self.config["server"], "hostname": "localhost",
                                           "cleartext": False, "allowNavigation": []},
                  "android": {"allowMixedContent": False}}
        changed = {**self.assets, "capacitor.config.json": json.dumps(config).encode()}
        self.pair(changed, changed)
        self.assertEqual(verify_payload(self.apk, self.aab)[0], 5)

    def test_identical_archives_with_broken_startup_references_are_rejected(self):
        for html in (
            b'<html></html>',
            b'<script type="module" src="./assets/missing.js"></script>',
            b'<script type="module" src="https://example.org/app.js"></script>',
            b'<script type="module" src="../assets/app.js"></script>',
            b'<base href="https://example.org/"><script type="module" src="./assets/app.js"></script>',
            b'<script type="module" src="./assets/app.js"></script><link rel="stylesheet" href="./assets/missing.css">',
        ):
            with self.subTest(html=html):
                changed = {**self.assets, "public/index.html": html}
                self.pair(changed, changed)
                with self.assertRaises(ValueError):
                    verify_payload(self.apk, self.aab)
        changed = {**self.assets, "public/assets/app.js": b""}
        self.pair(changed, changed)
        with self.assertRaises(ValueError):
            verify_payload(self.apk, self.aab)

    def test_missing_root_or_polyfill_order_is_rejected(self):
        polyfill = b'<script src="./assets/nova-core-polyfills.js"></script>'
        module = b'<script type="module" src="./assets/app.js"></script>'
        for html in (self.html.replace(b'id="root"', b'id="other"'),
                     self.html.replace(polyfill + module, module + polyfill),
                     self.html.replace(polyfill, b""),
                     self.html.replace(module, module + module)):
            with self.subTest(html=html):
                changed = {**self.assets, "public/index.html": html}
                self.pair(changed, changed)
                with self.assertRaises(ValueError):
                    verify_payload(self.apk, self.aab)
        missing = {k: v for k, v in self.assets.items() if k != "public/assets/nova-core-polyfills.js"}
        self.pair(missing, missing)
        with self.assertRaises(ValueError):
            verify_payload(self.apk, self.aab)

    def test_startup_requires_executable_scripts_and_actual_mount_container(self):
        for html in (
            self.html.replace(b'<div id="root"></div>', b'<img id="root">'),
            self.html.replace(b'/* recovery */', b' '),
            self.html.replace(b'data-nova-boot-error="1"', b'data-nova-boot-error="1" type="module"'),
            self.html.replace(b'src="./assets/nova-core-polyfills.js"', b'defer src="./assets/nova-core-polyfills.js"'),
            self.html.replace(b'src="./assets/nova-core-polyfills.js"', b'type="application/json" src="./assets/nova-core-polyfills.js"'),
            self.html.replace(b'type="module"', b'async type="module"'),
            self.html.replace(b'type="module"', b'nomodule type="module"'),
            self.html.replace(b'type="module"', b'type="module" type="text/javascript"'),
        ):
            with self.subTest(html=html):
                changed = {**self.assets, "public/index.html": html}
                self.pair(changed, changed)
                with self.assertRaises(ValueError):
                    verify_payload(self.apk, self.aab)

    def test_identical_archives_with_incomplete_native_plugin_registry_are_rejected(self):
        valid = json.loads(self.assets["capacitor.plugins.json"])
        for registry in ({}, [], valid[:-1], valid + valid[:1],
                         [{**valid[0], "classpath": "wrong.Class"}] + valid[1:],
                         [{"pkg": valid[0]["pkg"]}] + valid[1:]):
            with self.subTest(registry=registry):
                changed = {**self.assets, "capacitor.plugins.json": json.dumps(registry).encode()}
                self.pair(changed, changed)
                with self.assertRaises(ValueError):
                    verify_payload(self.apk, self.aab)

    def test_duplicate_and_unsafe_entries_rejected(self):
        self.pair()
        with warnings.catch_warnings():
            warnings.simplefilter("ignore", UserWarning)
            with ZipFile(self.aab, "a") as archive:
                archive.writestr("base/assets/public/index.html", b"duplicate")
        with self.assertRaisesRegex(ValueError, "Duplicate"):
            verify_payload(self.apk, self.aab)
        self.pair(other={**self.assets, "public/../outside.js": b"bad"})
        with self.assertRaisesRegex(ValueError, "Unsafe"):
            verify_payload(self.apk, self.aab)


if __name__ == "__main__":
    unittest.main()
