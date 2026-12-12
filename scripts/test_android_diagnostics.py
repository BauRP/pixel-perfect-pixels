import unittest
from summarize_android_diagnostics import classify

APP = (
    "11-03 E/AndroidRuntime( 9): FATAL EXCEPTION: main\n"
    "11-03 E/AndroidRuntime( 9): Process: app.lovable.privacygallery, PID: 9\n"
)
LAUNCHER = (
    "11-03 E/AndroidRuntime( 9): FATAL EXCEPTION: main\n"
    "11-03 E/AndroidRuntime( 9): Process: com.google.android.apps.nexuslauncher, PID: 9\n"
)


class DiagnosticsTests(unittest.TestCase):
    def test_black_system_settings_screen_is_reported_as_emulator_failure(self):
        outcome = classify("[NovaBoot] react-root-committed", "script: 1", "", "unpainted")
        self.assertEqual(outcome["diagnosis"], "SYSTEM_COMPOSITOR_UNRELIABLE")
        self.assertEqual(outcome["system_baseline"], "unpainted")

    def test_valid_system_screen_does_not_hide_gallery_failures(self):
        outcome = classify("[NovaBoot] state-waiting-for-layout", "script: 1",
                           "", "painted")
        self.assertEqual(outcome["diagnosis"], "ROUTE_MOUNTED_BUT_NATIVE_LAYOUT_UNVERIFIED")
        self.assertEqual(outcome["system_baseline"], "painted")

    def test_resumed_gallery_with_launcher_focus_is_reported_without_falsely_passing(self):
        foreground = ("FAIL: gallery resumed without its focused window for portrait\\n"
                      "FAIL: the gallery process/window did not survive either launch\\n")
        summary = classify("[NovaBoot] react-root-committed",
                           "Java tests: 0 | native shell smoke: 1 | script: 1",
                           foreground, "painted")
        self.assertEqual(summary["resumed_gallery_without_window_focus"], 1)
        self.assertTrue(summary["wrong_foreground"])
        self.assertNotEqual(summary["diagnosis"], "PASS_WITH_CONFIRMED_PAINT")

    def test_launcher_crashes_are_not_gallery_crashes(self):
        summary = classify(LAUNCHER + "[NovaBoot] react-root-committed", "script: 1", "")
        self.assertEqual(summary["app_crashes"], 0)
        self.assertEqual(summary["launcher_crashes"], 1)
        self.assertEqual(summary["diagnosis"], "ROUTE_NOT_VISIBLE_AFTER_REACT_COMMIT")

    def test_gallery_crash_is_reported_separately(self):
        summary = classify(APP + "[NovaBoot] route-visible", "script: 1", "")
        self.assertEqual(summary["app_crashes"], 1)
        self.assertEqual(summary["diagnosis"], "GALLERY_PROCESS_CRASH")

    def test_native_webview_tombstone_counts_actual_victim_and_deduplicates(self):
        # Exact shape from matrix399 (debuggerd PID is not the app PID).
        header = ("12-11 18:30:26.623 F/DEBUG   ( 5314): pid: 4055, tid: 4055, "
                  "name: .privacygallery  >>> app.lovable.privacygallery <<<\n")
        result = classify(header, "Java tests: 1 | script: 1", "", "painted", "", header)
        self.assertEqual(result["app_crashes"], 1)
        self.assertEqual(result["app_java_crashes"], 0)
        self.assertEqual(result["app_native_crashes"], 1)
        self.assertEqual(result["diagnosis"], "GALLERY_OR_TEST_NATIVE_PROCESS_CRASH")
        self.assertEqual(classify("", "script: 1", "", crash_log=header)["app_native_crashes"], 1)

    def test_skia_unknown_glyph_mask_is_reported_separately(self):
        log = ('12-12 02:02:10.287 I/chromium( 4537): [INFO:SkGlyph.cpp(48)] '
               '../../third_party/skia/src/core/SkGlyph.cpp:48: fatal error: "Unknown mask format."\n'
               '12-12 02:04:44.450 I/chromium( 7483): [INFO:SkGlyph.cpp(48)] '
               'fatal error: "Unknown mask format."\n')
        outcome = classify(log, "script: 1", "")
        self.assertEqual(outcome["skia_unknown_glyph_mask_errors"], 2)
        self.assertEqual(outcome["app_native_crashes"], 0)

    def test_native_crashes_of_test_and_system_are_distinct(self):
        log = ("12-11 18:30:26.623 F/DEBUG (5314): pid: 4055, tid: 4055, "
               "name: test >>> app.lovable.privacygallery.test <<<\n"
               "12-11 18:30:27.623 F/DEBUG (5315): pid: 5, tid: 5, "
               "name: launcher >>> com.google.android.apps.nexuslauncher <<<\n"
               "12-11 18:30:28.623 F/DEBUG (5316): pid: 6, tid: 6, "
               "name: settings >>> com.android.settings <<<\n")
        result = classify(log, "script: 1", "")
        self.assertEqual(result["app_crashes"], 0)
        self.assertEqual(result["test_native_crashes"], 1)
        self.assertEqual(result["launcher_crashes"], 1)
        self.assertEqual(result["other_system_crashes"], 1)
        self.assertEqual(result["diagnosis"], "GALLERY_OR_TEST_NATIVE_PROCESS_CRASH")

    def test_low_memory_process_kill_without_java_exception_is_visible(self):
        log = "\n".join([
            "I/lowmemorykiller( 156): Kill 'app.lovable.privacygallery.test' (2924), uid 10131",
            "I/lowmemorykiller( 156): Kill 'app.lovable.privacygallery' (2726), uid 10130",
            "E/lowmemorykiller( 1725): Kill 'app.lovable.privacygallery:renderer' (4000)",
            "I/lowmemorykiller( 156): Kill 'com.android.settings' (2222)",
        ])
        result = classify(log, "Java tests: 1 | script: 1", "", "painted")
        self.assertEqual(result["app_crashes"], 0)
        self.assertEqual(result["app_low_memory_kills"], 2)
        self.assertEqual(result["test_low_memory_kills"], 1)
        self.assertEqual(result["diagnosis"], "GALLERY_OR_TEST_PROCESS_LOW_MEMORY_KILL")

    def test_separate_root_provider_and_dom_probe_markers_do_not_infer_success(self):
        log = "\n".join([
            "[NovaBoot] react-root-committed",
            "[NovaBoot] react-initial-flush-finished",
            "[NovaBoot] router-provider-committed",
            "[NovaBoot] root-route-committed",
            "W/NovaGalleryBoot( 7): DOM probe stage=before-reload result=CALLBACK_TIMEOUT",
            "W/NovaGalleryBoot( 7): DOM probe stage=native-fallback result=CALLBACK_TIMEOUT",
        ])
        summary = classify(log, "Java tests: 1 | native shell smoke: 1 | script: 1", "", "painted")
        for name in ("react_initial_flush_finished", "router_provider_committed", "root_route_committed"):
            self.assertEqual(summary["boot_phases"][name], 1)
        self.assertEqual(summary["dom_probe_callback_timeouts"], 2)
        self.assertEqual(summary["diagnosis"], "ROUTE_NOT_VISIBLE_AFTER_REACT_COMMIT")

    def test_initial_commit_layout_report_is_not_a_paint_certificate(self):
        log = "\n".join([
            "[NovaBoot] react-root-committed",
            "[NovaBoot] initial-layout-report-start",
            "[NovaBoot] initial-layout-report-finished",
            "[NovaBoot] initial-layout-report-start",
            "[NovaBoot] initial-layout-report-failed",
        ])
        result = classify(log, "Java tests: 1 | native shell smoke: 1 | script: 1", "", "painted")
        self.assertEqual(result["boot_phases"]["initial_layout_report_start"], 2)
        self.assertEqual(result["boot_phases"]["initial_layout_report_finished"], 1)
        self.assertEqual(result["boot_phases"]["initial_layout_report_failed"], 1)
        self.assertNotEqual(result["diagnosis"], "PASS_WITH_CONFIRMED_PAINT")

    def test_native_layout_ack_and_current_js_readiness_are_distinct_from_paint(self):
        log = "\n".join([
            "React navigation evidence: OK",
            "[NovaBoot] layout-ack-js",
            "[NovaBoot] layout-js-ready",
        ])
        result = classify(log, "Java tests: 1 | native shell smoke: 1 | script: 1", "", "painted")
        self.assertEqual(result["boot_phases"]["layout_ready"], 1)
        self.assertEqual(result["boot_phases"]["layout_ack_js"], 1)
        self.assertEqual(result["boot_phases"]["layout_js_ready"], 1)
        self.assertEqual(result["boot_phases"]["first_frame"], 0)
        self.assertNotEqual(result["diagnosis"], "PASS_WITH_CONFIRMED_PAINT")

    def test_alternate_layout_transport_is_not_a_paint_certificate(self):
        log = "Layout web-message posted\n[NovaBoot] layout-webmessage-received"
        result = classify(log, "Java tests: 1 | native shell smoke: 1 | script: 1", "", "painted")
        self.assertEqual(result["boot_phases"]["layout_webmessage_posted"], 1)
        self.assertEqual(result["boot_phases"]["layout_webmessage_received"], 1)
        self.assertEqual(result["boot_phases"]["first_frame"], 0)
        self.assertNotEqual(result["diagnosis"], "PASS_WITH_CONFIRMED_PAINT")

    def test_failed_cold_launch_cannot_be_overruled_by_later_success(self):
        log = "\n".join(["[NovaBoot] first-paint-stage-released",
                         "[NovaBoot] local-router-import-start",
                         "Unanswered startup JS probe: one fresh Activity recovery",
                         "First gallery compositor frame confirmed"])
        summary = classify(log, "Java tests: 0 | native shell smoke: 0 | cold launch: 1 | script: 1", "", "painted")
        self.assertEqual(summary["diagnosis"], "COLD_GALLERY_LAUNCH_FAILED")
        self.assertEqual(summary["boot_phases"]["first_paint_stage_released"], 1)
        self.assertEqual(summary["boot_phases"]["local_router_import_start"], 1)
        self.assertEqual(summary["fresh_startup_recreations"], 1)

    def test_router_failure_precedes_generic_route_timeout(self):
        summary = classify(
            "[NovaBoot] react-root-committed\n[NovaBoot] router-load-rejected",
            "script: 1", "")
        self.assertEqual(summary["diagnosis"], "ROUTER_LOAD_REJECTED")

    def test_success_requires_passed_tests_and_real_first_frame(self):
        log = "\n".join([
            "[NovaBoot] entry-loaded", "[NovaBoot] react-root-committed",
            "[NovaBoot] route-visible", "React gallery UI mounted",
            "First gallery compositor frame confirmed",
        ])
        result = classify(log, "Java tests: 0 | native shell smoke: 0 | script: 0", "")
        self.assertEqual(result["diagnosis"], "PASS_WITH_CONFIRMED_PAINT")
        self.assertEqual(classify(log, "script: 1", "")["diagnosis"], "NEEDS_MANUAL_REVIEW")

    def test_route_only_readiness_is_not_a_passing_native_layout(self):
        summary = classify(
            "[NovaBoot] entry-loaded\n[NovaBoot] react-root-committed\n"
            "[NovaBoot] state-waiting-for-layout\n[NovaBoot] router-load-resolved",
            "Java tests: 1 | native shell smoke: 1 | script: 1", "")
        self.assertEqual(summary["diagnosis"], "ROUTE_MOUNTED_BUT_NATIVE_LAYOUT_UNVERIFIED")
        self.assertEqual(summary["boot_phases"]["route_without_safe_layout"], 1)

    def test_route_without_persistent_shell_is_separate(self):
        summary = classify("[NovaBoot] state-waiting-for-shell", "script: 1", "")
        self.assertEqual(summary["diagnosis"], "ROUTE_WITHOUT_PERSISTENT_ANDROID_SHELL")

    def test_untrusted_system_insets_are_a_failure(self):
        result = classify(
            "[NovaBoot] route-visible\n[NovaLayout] NATIVE_INSETS_PENDING",
            "script: 1", "")
        self.assertEqual(result["diagnosis"], "UNVALIDATED_SYSTEM_BAR_OR_NAV_GEOMETRY")
        self.assertIn("NATIVE_INSETS_PENDING", result["layout_issue_types"])
    
    def test_post_resize_system_control_detects_emulator_compositor_fault(self):
        summary = classify("[NovaBoot] state-waiting-for-layout",
                           "Java tests: 1 | native shell smoke: 1 | script: 1", "",
                           "painted", "unpainted")
        self.assertEqual(summary["diagnosis"], "SYSTEM_COMPOSITOR_UNRELIABLE_AFTER_RESIZE")
        self.assertEqual(summary["system_after_resize"], "unpainted")
        self.assertEqual(classify("[NovaBoot] state-waiting-for-layout", "script: 1",
                                  "", "painted", "painted")["diagnosis"],
                         "ROUTE_MOUNTED_BUT_NATIVE_LAYOUT_UNVERIFIED")

if __name__ == "__main__":
    unittest.main()
