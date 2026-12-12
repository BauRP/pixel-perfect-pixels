#!/usr/bin/env python3
"""Summarize measured emulator boot phases; never infer success from a process alone."""
from pathlib import Path
import json
import re
import sys

APP = "app.lovable.privacygallery"


def native_crash_headers(log: str) -> set[tuple[str, str]]:
    """Android debuggerd tombstones identify the actual victim, not the
    crash-dumper PID in logcat's prefix. Deduplicate the crash buffer
    copied before independent shell smoke against the final log."""
    return {
        (match.group(0), match.group(1))
        for match in re.finditer(
            r"(?m)^.*F/DEBUG\s*\(\s*\d+\):\s+pid:\s*\d+,\s*tid:\s*\d+,"
            r"[^\n]*?>>>\s*([^\s<]+)\s*<<<[^\n]*$", log)
    }


def classify(log: str, result: str, foreground: str, baseline: str = "",
             post_resize: str = "", crash_log: str = "") -> dict:
    # AndroidRuntime names its failing process on the line AFTER FATAL.
    # Most of the Android 10/13 "fatal" reports were actually Google's
    # emulator Launcher, not Nova Gallery. Keep those distinct.
    fatal_processes = re.findall(
        r"FATAL EXCEPTION:[^\n]*\n[^\n]*Process:\s*([^,\s]+)", log
    )
    app_java_crashes = sum(p == APP or p.startswith(APP + ":") for p in fatal_processes)
    native_events = native_crash_headers(log) | native_crash_headers(crash_log)
    native_processes = [process for _, process in native_events]
    app_native_crashes = sum(p == APP or p.startswith(APP + ":") for p in native_processes)
    test_native_crashes = sum(p == APP + ".test" or p.startswith(APP + ".test:")
                              for p in native_processes)
    app_crashes = app_java_crashes + app_native_crashes
    launcher_crashes = sum("launcher" in p.lower() for p in fatal_processes + native_processes)
    # Android's low-memory killer need not emit a Java FATAL EXCEPTION.
    # Keep test APK kills separate from direct app/renderer process kills.
    low_memory_processes = re.findall(
        r"(?im)^.*(?:lowmemorykiller|lmkd)[^\n]*?\bKill(?:ing)?\s+'([^']+)'", log)
    app_low_memory_kills = sum(p == APP or p.startswith(APP + ":") for p in low_memory_processes)
    test_low_memory_kills = sum(p == APP + ".test" or p.startswith(APP + ".test:")
                                for p in low_memory_processes)
    phase_names = {
        "entry_loaded": "[NovaBoot] entry-loaded",
        "first_paint_stage_released": "[NovaBoot] first-paint-stage-released",
        "local_router_import_start": "[NovaBoot] local-router-import-start",
        "router_created": "[NovaBoot] router-created",
        "router_load_resolved": "[NovaBoot] router-load-resolved",
        "router_load_rejected": "[NovaBoot] router-load-rejected",
        "react_root_committed": "[NovaBoot] react-root-committed",
        "react_initial_flush_finished": "[NovaBoot] react-initial-flush-finished",
        "router_provider_committed": "[NovaBoot] router-provider-committed",
        "root_route_committed": "[NovaBoot] root-route-committed",
        "initial_layout_report_start": "[NovaBoot] initial-layout-report-start",
        "initial_layout_report_finished": "[NovaBoot] initial-layout-report-finished",
        "initial_layout_report_failed": "[NovaBoot] initial-layout-report-failed",
        "insets_js_request": "[NovaBoot] insets-read-start",
        "insets_native_request": "Insets bridge request received",
        "insets_native_measured": "Insets bridge measured reply",
        "insets_native_pending": "Insets bridge pending reply",
        "insets_js_reply": "[NovaBoot] insets-read-replied",
        "insets_js_measured": "[NovaBoot] insets-read-measured",
        "router_timeout": "[NovaBoot] router-route-timeout",
        "route_visible": "[NovaBoot] route-visible",
        "route_without_safe_layout": "[NovaBoot] state-waiting-for-layout",
        "route_without_shell": "[NovaBoot] state-waiting-for-shell",
        "route_not_rendered": "[NovaBoot] state-waiting-for-route",
        "layout_native_reply": "[NovaBoot] layout-native-reply",
        "layout_ack_js": "[NovaBoot] layout-ack-js",
        "layout_webmessage_posted": "Layout web-message posted",
        "layout_webmessage_received": "[NovaBoot] layout-webmessage-received",
        "layout_js_ready": "[NovaBoot] layout-js-ready",
        "layout_ready": "React navigation evidence: OK",
        "react_mounted": "React gallery UI mounted",
        "first_frame": "First gallery compositor frame confirmed",
        "visual_state_requested": "Startup visual state requested",
        "visual_state_redraw": "Startup visual state redraw requested",
    }
    phases = {name: log.count(marker) for name, marker in phase_names.items()}
    issues = re.findall(r"\[NovaLayout\] ([A-Z_]+)", log)

    if baseline.strip() == "unpainted":
        diagnosis = "SYSTEM_COMPOSITOR_UNRELIABLE"
    elif post_resize.strip() == "unpainted" and "script: 1" in result:
        diagnosis = "SYSTEM_COMPOSITOR_UNRELIABLE_AFTER_RESIZE"
    elif "cold launch: 1" in result:
        diagnosis = "COLD_GALLERY_LAUNCH_FAILED"
    elif phases["router_load_rejected"]:
        diagnosis = "ROUTER_LOAD_REJECTED"
    elif app_native_crashes or test_native_crashes:
        diagnosis = "GALLERY_OR_TEST_NATIVE_PROCESS_CRASH"
    elif app_crashes:
        diagnosis = "GALLERY_PROCESS_CRASH"
    elif app_low_memory_kills or test_low_memory_kills:
        diagnosis = "GALLERY_OR_TEST_PROCESS_LOW_MEMORY_KILL"
    elif phases["route_without_shell"] and not phases["react_mounted"]:
        diagnosis = "ROUTE_WITHOUT_PERSISTENT_ANDROID_SHELL"
    elif phases["route_without_safe_layout"] and not phases["react_mounted"]:
        diagnosis = "ROUTE_MOUNTED_BUT_NATIVE_LAYOUT_UNVERIFIED"
    elif phases["react_root_committed"] and not phases["route_visible"]:
        diagnosis = "ROUTE_NOT_VISIBLE_AFTER_REACT_COMMIT"
    elif phases["react_mounted"] and not phases["first_frame"]:
        diagnosis = "REACT_MOUNTED_WITHOUT_PAINT"
    elif issues and not phases["react_mounted"]:
        diagnosis = "UNVALIDATED_SYSTEM_BAR_OR_NAV_GEOMETRY"
    elif phases["first_frame"] and "Java tests: 0" in result and "script: 0" in result:
        diagnosis = "PASS_WITH_CONFIRMED_PAINT"
    elif phases["entry_loaded"] == 0:
        diagnosis = "ANDROID_JS_ENTRY_NOT_OBSERVED"
    else:
        diagnosis = "NEEDS_MANUAL_REVIEW"

    return {
        "result": result.strip(),
        "diagnosis": diagnosis,
        "boot_phases": phases,
        "layout_issue_types": sorted(set(issues)),
        "app_crashes": app_crashes,
        "app_java_crashes": app_java_crashes,
        "app_native_crashes": app_native_crashes,
        "skia_unknown_glyph_mask_errors": len(re.findall(
            r'(?m)^.*[Ii]/chromium[^\n]*SkGlyph\.cpp[^\n]*Unknown mask format[^\n]*
        "test_native_crashes": test_native_crashes,
        "app_low_memory_kills": app_low_memory_kills,
        "test_low_memory_kills": test_low_memory_kills,
        "launcher_crashes": launcher_crashes,
        "other_system_crashes": max(0, len(fatal_processes) + len(native_processes)
                                    - app_crashes - test_native_crashes - launcher_crashes),
        "native_fallback_count": log.count("Local WebView never rendered; showing native recovery UI"),
        "fresh_startup_recreations": log.count("Unanswered startup JS probe: one fresh Activity recovery"),
        "dom_probe_callback_timeouts": len(re.findall(
            r"NovaGalleryBoot[^\n]*DOM probe stage=[^\n]*result=CALLBACK_TIMEOUT", log)),
        "startup_software_retries": log.count("Startup software compositor fallback"),
        "paint_software_retries": log.count("One software-compositor retry"),
        "native_bridge_undefined": log.count("Cannot read property 'triggerEvent' of undefined"),
        "early_safe_area_errors": log.count("Error injecting safe area CSS"),
        "webview_renderer_errors": len(re.findall(
            r"render process gone|renderer process crash|Failed to find ColorBuffer", log, re.I)),
        "play_services_provider_kills": len(re.findall(
            r"Killing .*app\.lovable\.privacygallery.*depends on provider.*google", log)),
        "wrong_foreground": "FAIL: " in foreground,
        "resumed_gallery_without_window_focus": foreground.count(
            "FAIL: gallery resumed without its focused window"),
        "system_baseline": baseline.strip() or "not_collected",
        "system_after_resize": post_resize.strip() or "not_collected",
    }


def main() -> None:
    root = Path(sys.argv[1] if len(sys.argv) > 1 else "emulator-diagnostics")

    def read(name: str) -> str:
        path = root / name
        return path.read_text(encoding="utf-8", errors="replace") if path.exists() else ""

    # If Settings itself stops painting after a viewport resize, preserve
    # that evidence without silently treating the broken APK test as passed.
    post_resize = read("system-health-compact.txt") or read("system-health-large_text_small_window.txt")
    state = classify(read("logcat.txt"), read("result.txt"), read("foreground.txt"),
                     read("system-baseline.txt"), post_resize,
                     read("instrumentation-crash-logcat.txt"))
    root.mkdir(parents=True, exist_ok=True)
    (root / "classification.json").write_text(
        json.dumps(state, indent=2, sort_keys=True) + "\n", encoding="utf-8")
    print("Nova CI emulator diagnostics: " + json.dumps(state, sort_keys=True))


if __name__ == "__main__":
    main()
, log)),
        "test_native_crashes": test_native_crashes,
        "app_low_memory_kills": app_low_memory_kills,
        "test_low_memory_kills": test_low_memory_kills,
        "launcher_crashes": launcher_crashes,
        "other_system_crashes": max(0, len(fatal_processes) + len(native_processes)
                                    - app_crashes - test_native_crashes - launcher_crashes),
        "native_fallback_count": log.count("Local WebView never rendered; showing native recovery UI"),
        "fresh_startup_recreations": log.count("Unanswered startup JS probe: one fresh Activity recovery"),
        "dom_probe_callback_timeouts": len(re.findall(
            r"NovaGalleryBoot[^\n]*DOM probe stage=[^\n]*result=CALLBACK_TIMEOUT", log)),
        "startup_software_retries": log.count("Startup software compositor fallback"),
        "paint_software_retries": log.count("One software-compositor retry"),
        "native_bridge_undefined": log.count("Cannot read property 'triggerEvent' of undefined"),
        "early_safe_area_errors": log.count("Error injecting safe area CSS"),
        "webview_renderer_errors": len(re.findall(
            r"render process gone|renderer process crash|Failed to find ColorBuffer", log, re.I)),
        "play_services_provider_kills": len(re.findall(
            r"Killing .*app\.lovable\.privacygallery.*depends on provider.*google", log)),
        "wrong_foreground": "FAIL: " in foreground,
        "resumed_gallery_without_window_focus": foreground.count(
            "FAIL: gallery resumed without its focused window"),
        "system_baseline": baseline.strip() or "not_collected",
        "system_after_resize": post_resize.strip() or "not_collected",
    }


def main() -> None:
    root = Path(sys.argv[1] if len(sys.argv) > 1 else "emulator-diagnostics")

    def read(name: str) -> str:
        path = root / name
        return path.read_text(encoding="utf-8", errors="replace") if path.exists() else ""

    # If Settings itself stops painting after a viewport resize, preserve
    # that evidence without silently treating the broken APK test as passed.
    post_resize = read("system-health-compact.txt") or read("system-health-large_text_small_window.txt")
    state = classify(read("logcat.txt"), read("result.txt"), read("foreground.txt"),
                     read("system-baseline.txt"), post_resize,
                     read("instrumentation-crash-logcat.txt"))
    root.mkdir(parents=True, exist_ok=True)
    (root / "classification.json").write_text(
        json.dumps(state, indent=2, sort_keys=True) + "\n", encoding="utf-8")
    print("Nova CI emulator diagnostics: " + json.dumps(state, sort_keys=True))


if __name__ == "__main__":
    main()
