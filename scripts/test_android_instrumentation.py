import unittest

from check_android_instrumentation import instrumentation_passed, completed_cases, verify_isolated


SUCCESS = """INSTRUMENTATION_STATUS_CODE: 1
INSTRUMENTATION_STATUS: test=galleryOpens
INSTRUMENTATION_STATUS_CODE: 0
INSTRUMENTATION_CODE: -1
"""
BROKEN_API24 = """INSTRUMENTATION_STATUS: test=settingsThemeSwitchSurvivesWebViewReload
INSTRUMENTATION_STATUS: stack=java.lang.AssertionError: Could not open theme selector
INSTRUMENTATION_STATUS_CODE: -2
Tests run: 36,  Failures: 1
INSTRUMENTATION_CODE: -1
"""


class InstrumentationVerdictTests(unittest.TestCase):
    def test_real_success(self):
        self.assertTrue(instrumentation_passed(SUCCESS))

    def test_false_positive_native_exit_on_failed_theme_switch(self):
        self.assertFalse(instrumentation_passed(BROKEN_API24))

    def test_zero_tests_cannot_pass(self):
        self.assertFalse(instrumentation_passed("INSTRUMENTATION_CODE: -1\n"))

    def test_missing_completion_cannot_pass(self):
        self.assertFalse(instrumentation_passed(
            "INSTRUMENTATION_STATUS_CODE: 0\n"))

    def test_explicit_instrumentation_failure_is_rejected(self):
        self.assertFalse(instrumentation_passed(
            SUCCESS + "INSTRUMENTATION_FAILED: runner died\n"))

    def test_failure_summary_is_rejected_even_if_status_marker_missing(self):
        self.assertFalse(instrumentation_passed(
            SUCCESS + "Tests run: 36,  Failures: 1\n"))


def case_log(*cases):
    records = []
    for cls, method in cases:
        for code in (1, 0):
            records.extend((f"INSTRUMENTATION_STATUS: class={cls}",
                            f"INSTRUMENTATION_STATUS: numtests={len(cases)}",
                            f"INSTRUMENTATION_STATUS: test={method}",
                            f"INSTRUMENTATION_STATUS_CODE: {code}"))
    return "\n".join(records + ["INSTRUMENTATION_CODE: -1", ""])


class IsolatedCoverageTests(unittest.TestCase):
    a = ("example.Arabic", "settings")
    b = ("example.Viewer", "photo")

    def test_every_discovered_case_is_required(self):
        self.assertEqual(verify_isolated(case_log(self.a, self.b),
                                        [case_log(self.a), case_log(self.b)]), 2)
        with self.assertRaises(ValueError):
            verify_isolated(case_log(self.a, self.b), [case_log(self.a)])

    def test_duplicate_or_wrong_case_does_not_certify_coverage(self):
        with self.assertRaises(ValueError):
            verify_isolated(case_log(self.a, self.b), [case_log(self.a), case_log(self.a)])
        with self.assertRaises(ValueError):
            verify_isolated(case_log(self.a), [case_log(self.b)])

    def test_process_death_or_unfinished_test_is_not_success(self):
        good = case_log(self.a)
        with self.assertRaises(ValueError):
            completed_cases(good.replace("INSTRUMENTATION_CODE: -1",
                "INSTRUMENTATION_RESULT: shortMsg=Process crashed.\nINSTRUMENTATION_CODE: 0"))
        with self.assertRaises(ValueError):
            completed_cases(good.replace("INSTRUMENTATION_STATUS_CODE: 0", "INSTRUMENTATION_STATUS_CODE: 1"))

    def test_mismatched_runner_count_and_multiple_exit_codes_are_rejected(self):
        good = case_log(self.a)
        with self.assertRaises(ValueError):
            completed_cases(good.replace("numtests=1", "numtests=2"))
        with self.assertRaises(ValueError):
            completed_cases(good + "INSTRUMENTATION_CODE: -1\n")

    def test_ignored_case_or_nonpassing_status_is_not_silently_accepted(self):
        with self.assertRaises(ValueError):
            completed_cases(case_log(self.a).replace("INSTRUMENTATION_STATUS_CODE: 0",
                                                      "INSTRUMENTATION_STATUS_CODE: -3"))


if __name__ == "__main__":
    unittest.main()
