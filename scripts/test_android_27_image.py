import unittest
from select_android27_image import select_image


class Android27ImageTest(unittest.TestCase):
    def test_prefers_google_exact_api_and_abi(self):
        self.assertEqual(select_image("system-images;android-27;google_apis;x86 | 1 | Google\n"
                                      "system-images;android-27;default;x86_64 | 1 | AOSP"),
                         ("google_apis", "x86"))
        self.assertEqual(select_image("system-images;android-27;google_apis;x86_64 | 1 | Google"),
                         ("google_apis", "x86_64"))

    def test_allows_exact_aosp_when_google_unavailable(self):
        self.assertEqual(select_image("system-images;android-27;default;x86 | 1 | AOSP"),
                         ("default", "x86"))

    def test_never_substitutes_different_api_or_unsupported_arch(self):
        for catalog in ("", "system-images;android-28;google_apis;x86_64 | 1 | Google",
                        "system-images;android-27;google_apis;arm64-v8a | 1 | ARM",
                        "other | system-images;android-27;google_apis;x86 | 1"):
            with self.subTest(catalog=catalog), self.assertRaises(ValueError):
                select_image(catalog)
