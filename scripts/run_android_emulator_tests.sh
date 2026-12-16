#!/usr/bin/env bash
# Run independent Java instrumentation and shell smoke, even if one fails.
# This distinguishes a slow WebView JS callback from a native app crash.
set -euo pipefail
mkdir -p emulator-diagnostics
APP_APK="emulator-apks/app-debug.apk"
TEST_APK="emulator-apks/app-debug-androidTest.apk"
test -s "$APP_APK" || { echo "Missing shared application APK"; exit 1; }
test -s "$TEST_APK" || { echo "Missing shared instrumentation APK"; exit 1; }
sha256sum "$APP_APK" "$TEST_APK" > emulator-diagnostics/apk-sha256.txt
status_tests=0
status_shell=0
status_cold=0
on_exit() {
  status=$?
  # These are disposable GitHub CI emulators, never personal phones.
  # A stalled Android service must not hold the EXIT handler indefinitely.
  timeout 15s adb logcat -d -v time > emulator-diagnostics/logcat.txt 2>&1 || true
  timeout 15s adb shell dumpsys webviewupdate > emulator-diagnostics/webview-provider.txt 2>&1 || true
  timeout 15s adb shell dumpsys window > emulator-diagnostics/window.txt 2>&1 || true
  timeout 15s adb shell dumpsys power > emulator-diagnostics/power.txt 2>&1 || true
  timeout 15s adb shell dumpsys activity activities > emulator-diagnostics/activities.txt 2>&1 || true
  timeout 15s adb shell df -h /data > emulator-diagnostics/disk.txt 2>&1 || true
  timeout 15s adb shell dumpsys package app.lovable.privacygallery > emulator-diagnostics/package.txt 2>&1 || true
  # Capture both actual window dimensions and density alongside the result;
  # reviewers must not conflate physical emulator pixels with CSS dp.
  timeout 15s adb shell wm size > emulator-diagnostics/final-display-size.txt 2>&1 || true
  timeout 15s adb shell wm density > emulator-diagnostics/final-display-density.txt 2>&1 || true
  # Preserve the boot errors which are otherwise buried in large logcat.
  grep -E 'NovaGalleryBoot|AndroidCompatTest|Capacitor/Console.*(\[NovaBoot\]|\[NovaLayout\]|Error|Uncaught)|E/chromium|FATAL EXCEPTION|Input dispatching timed out' emulator-diagnostics/logcat.txt     > emulator-diagnostics/boot-errors.txt 2>/dev/null || true
  echo "Java tests: $status_tests | native shell smoke: $status_shell | cold launch: $status_cold | script: $status" > emulator-diagnostics/result.txt
  python3 scripts/summarize_android_diagnostics.py emulator-diagnostics || true
  # Surface only privacy-safe DOM probe markers in the CI job output. These
  # boolean/window-size details otherwise remain buried in ZIP artifacts.
  echo "Nova CI DOM probe evidence:"
  grep -E 'NovaGalleryBoot.*DOM probe (requested|stage=|unavailable)' \
    emulator-diagnostics/logcat.txt | tail -n 35 || true
}
trap on_exit EXIT
adb wait-for-device
adb devices -l
actual_api="$(adb shell getprop ro.build.version.sdk | tr -d '\r\n')"
actual_abi="$(adb shell getprop ro.product.cpu.abi | tr -d '\r\n')"
actual_provider="$(adb shell getprop ro.build.fingerprint | tr -d '\r\n')"
printf 'api=%s\nabi=%s\nfingerprint=%s\n' "$actual_api" "$actual_abi" "$actual_provider" > emulator-diagnostics/runtime-identity.txt
cat emulator-diagnostics/runtime-identity.txt
# No fallback may certify a different Android release or CPU architecture.
if [[ -n "${NOVA_EXPECTED_API:-}" && "$actual_api" != "$NOVA_EXPECTED_API" ]]; then
  echo "FAIL: emulator API differs from the requested matrix row"
  exit 1
fi
if [[ -n "${NOVA_EXPECTED_ABI:-}" && "$actual_abi" != "$NOVA_EXPECTED_ABI" ]]; then
  echo "FAIL: emulator ABI differs from the requested system image"
  exit 1
fi
# Do not let the emulator sleep and suspend WebView JS callbacks mid-test.
adb shell svc power stayon true || true
adb shell settings put system screen_off_timeout 1800000 || true
adb shell input keyevent KEYCODE_WAKEUP || true
adb shell wm dismiss-keyguard || true
adb shell input keyevent KEYCODE_HOME || true
# First verify that the disposable emulator can display a *system* UI.
# On API 29/33 the GPU sometimes gives black gallery screenshots and
# the system launcher itself repeatedly crashes. A black Settings screen
# reveals broken virtual display composition independently of this APK.
# This is diagnostic evidence, not an exemption for app test failures.
echo "unknown" > emulator-diagnostics/system-baseline.txt
if adb shell am start -W -a android.settings.SETTINGS > emulator-diagnostics/settings-launch.txt 2>&1; then
  sleep 3
  if adb exec-out screencap -p > emulator-diagnostics/system-baseline.png &&
     java scripts/ValidateScreenshot.java emulator-diagnostics/system-baseline.png > emulator-diagnostics/system-screenshot-result.txt 2>&1; then
    echo "painted" > emulator-diagnostics/system-baseline.txt
    echo "Emulator system Settings compositor painted correctly"
  else
    echo "unpainted" > emulator-diagnostics/system-baseline.txt
    echo "WARNING: system Settings screen is also blank, emulator GPU may be unusable"
  fi
else
  echo "unpainted" > emulator-diagnostics/system-baseline.txt
  echo "WARNING: Android Settings could not launch before app installation"
fi
adb shell input keyevent KEYCODE_HOME || true
# Validate installer/storage state separately, before the Android Gradle
# instrumentation runner attempts a split-APK install. Android 7 emulators
# occasionally fail while installing (0 tests), not in app code.
echo "Pre-test APK size:"
du -h "$APP_APK" || true
echo "Device data partition:"
adb shell df -h /data || true
adb shell pm trim-caches 1073741824 >/dev/null 2>&1 || true
if ! adb install -r "$APP_APK"; then
  echo "Pre-test APK installation failed; storage and PackageManager diagnostics:"
  adb shell df -h /data || true
  adb shell dumpsys package | head -35 || true
  exit 1
fi
# Layout tests must not be blocked by the first-run gallery permission
# sheet. Permissions are pre-granted ONLY in disposable CI emulators; the
# production app retains its ordinary user-controlled consent flow.
grant_smoke_media_permissions() {
  local sdk
  sdk="$(adb shell getprop ro.build.version.sdk | tr -d '\r')"
  if (( sdk >= 33 )); then
    adb shell pm grant app.lovable.privacygallery android.permission.READ_MEDIA_IMAGES
    adb shell pm grant app.lovable.privacygallery android.permission.READ_MEDIA_VIDEO
  else
    adb shell pm grant app.lovable.privacygallery android.permission.READ_EXTERNAL_STORAGE
  fi
  echo "CI layout-test media grants applied on API ${sdk}"
}
grant_smoke_media_permissions
# Reproduce the owner's real first opening before instrumentation has
# created/destroyed WebViews, changed application state or exercised ads.
# Preserve the exact cold launch evidence even if the later suite succeeds.
cold_launch() {
  local package=app.lovable.privacygallery pid focus
  # API26 previously returned before writing any cold-launch evidence.
  # Preserve the first failing command; do not silently certify a retry.
  : > emulator-diagnostics/cold-launch.txt
  local prepare_status=0
  timeout 15s adb shell am force-stop "$package" >> emulator-diagnostics/cold-launch.txt 2>&1 || prepare_status=$?
  if (( prepare_status != 0 )); then
    printf 'force_stop_exit=%s\n' "$prepare_status" >> emulator-diagnostics/cold-launch.txt
    echo "FAIL: cold launch force-stop exited $prepare_status"
    return 1
  fi
  # API26 logcat -c failed even though 108 app tests and shell smoke passed.
  # A unique marker in the main buffer is a stricter per-launch boundary
  # than relying on clearing all buffers. No old PID may lend its readiness.
  local marker="nova-cold-${GITHUB_RUN_ID:-local}-${GITHUB_RUN_ATTEMPT:-0}-$$-$RANDOM-$RANDOM"
  timeout 15s adb shell log -p i -t NovaColdStart "$marker" >> emulator-diagnostics/cold-launch.txt 2>&1 || prepare_status=$?
  if (( prepare_status != 0 )); then
    printf 'cold_marker_exit=%s\n' "$prepare_status" >> emulator-diagnostics/cold-launch.txt
    echo "FAIL: cold launch marker exited $prepare_status"
    return 1
  fi
  printf 'cold_marker=%s\n' "$marker" >> emulator-diagnostics/cold-launch.txt
  # Preserve evidence even when Android's activity launch command itself
  # times out or fails before the screenshot loop can start.
  local launch_status=0
  timeout 20s adb shell am start -W -n "$package/.MainActivity" >> emulator-diagnostics/cold-launch.txt 2>&1 || launch_status=$?
  if (( launch_status != 0 )); then
    printf '\nlaunch_command_exit=%s\n' "$launch_status" >> emulator-diagnostics/cold-launch.txt
    adb logcat -d -v threadtime > emulator-diagnostics/cold-launch-logcat.txt || true
    adb exec-out screencap -p > emulator-diagnostics/cold-launch.png || true
    adb shell dumpsys window > emulator-diagnostics/cold-launch-window.txt || true
    echo "FAIL: cold launch command exited $launch_status before pixel verification"
    return 1
  fi
  for attempt in $(seq 1 20); do
    pid="$(adb shell pidof "$package" | tr -d '\r' | awk '{print $1}')" || pid=""
    focus="$(adb shell dumpsys window | grep -m1 'mCurrentFocus=' || true)"
    if [[ -n "$pid" && "$focus" == *"$package"* ]]; then
      timeout 15s adb logcat -d -b main -v threadtime > emulator-diagnostics/cold-launch-logcat.txt || return 1
      if awk -v pid="$pid" -v marker="$marker" -f scripts/check_cold_start_log.awk emulator-diagnostics/cold-launch-logcat.txt; then
        if adb exec-out screencap -p > emulator-diagnostics/cold-launch.png &&
           java scripts/ValidateScreenshot.java emulator-diagnostics/cold-launch.png &&
           [[ "$(adb shell dumpsys window | grep -m1 'mCurrentFocus=' || true)" == *"$package"* ]] &&
           [[ "$(adb shell pidof "$package" | tr -d '\r' | awk '{print $1}')" == "$pid" ]]; then
          echo "Cold launch: measured gallery and actual foreground pixels confirmed"
          return 0
        fi
      fi
    fi
    sleep 2
  done
  adb logcat -d -v threadtime > emulator-diagnostics/cold-launch-logcat.txt || true
  adb exec-out screencap -p > emulator-diagnostics/cold-launch.png || true
  echo "FAIL: cold launch did not open the measured visible gallery"
  return 1
}
cold_launch || status_cold=1
adb shell am force-stop app.lovable.privacygallery || true
# Use the byte-identical instrumentation APK built once upstream. Avoid six
# simultaneous Gradle/Maven dependency downloads (429 Too Many Requests).
# Android's instrumentation exit code alone is sometimes 0 on test failures;
# require the explicit runner success marker as well.
run_memory_isolated_tests() {
  # Matrix395: Android 10/11 memory-pressure kills; matrix399:
  # Google API33 native WebView109 crash after Activity teardown.
  # Use fresh processes per discovered class without clearing data,
  # changing the APK, dropping tests or accepting a retry as PASS.
  local deadline=$((SECONDS + 1200)) remaining class class_log
  local discovery=emulator-diagnostics/instrumentation-discovery.txt
  local class_list=emulator-diagnostics/instrumentation-classes.txt
  local runner=app.lovable.privacygallery.test/androidx.test.runner.AndroidJUnitRunner
  local -a logs=() classes=()
  local failed=0
  mkdir -p emulator-diagnostics/instrumentation-classes
  : > emulator-diagnostics/instrumentation.txt
  if ! timeout 60s adb shell am instrument -w -r -e log true "$runner" > "$discovery" 2>&1 ||
     ! python3 scripts/check_android_instrumentation.py --classes "$discovery" > "$class_list"; then
    echo "FAIL: could not discover complete installed test suite"
    return 1
  fi
  mapfile -t classes < "$class_list"
  for class in "${classes[@]}"; do
    remaining=$((deadline - SECONDS))
    if (( remaining <= 0 )); then
      echo "FAIL: isolated instrumentation exceeded 20-minute suite budget"
      return 1
    fi
    class_log="emulator-diagnostics/instrumentation-classes/$class.txt"
    logs+=("$class_log")
    # Stop only disposable CI application/test processes, not their data.
    if ! timeout 10s adb shell am force-stop app.lovable.privacygallery.test ||
       ! timeout 10s adb shell am force-stop app.lovable.privacygallery; then
      echo "FAIL: could not isolate $class"
      return 1
    fi
    remaining=$((deadline - SECONDS))
    if (( remaining <= 0 )); then return 1; fi
    echo "Starting fresh AndroidJUnitRunner process for $class"
    if ! timeout --signal=TERM --kill-after=10s "${remaining}s" adb shell am instrument -w -r -e class "$class" "$runner" 2>&1 |
         tee "$class_log" -a emulator-diagnostics/instrumentation.txt; then
      failed=1
    fi
    if ! python3 scripts/check_android_instrumentation.py "$class_log"; then
      failed=1
      timeout 10s adb logcat -d -v time > "${class_log%.txt}-failure-logcat.txt" 2>&1 || true
    fi
    # Preserve memory pressure evidence before retiring the process.
    timeout 5s adb shell cat /proc/meminfo > "${class_log%.txt}-meminfo.txt" 2>&1 || true
  done
  # Even a clean exit from every class is insufficient if any discovered
  # test was omitted, duplicated, skipped or did not complete.
  if ! python3 scripts/check_android_instrumentation.py --verify-isolated "$discovery" "${logs[@]}"; then
    failed=1
  fi
  return "$failed"
}

if adb install -r "$TEST_APK"; then
  if [[ "$actual_api" == "29" || "$actual_api" == "30" || ( "$actual_api" == "33" && "$actual_provider" == google/* ) ]]; then
    run_memory_isolated_tests || status_tests=1
  else
  # API27 now boots and installs both APKs, but matrix363/364 spent
  # the entire remaining job budget inside this silent command. Preserve
  # live JUnit progress and reserve time for independent screenshot smoke.
  # A timeout is a failure, never a skipped or successful test.
  echo "Starting AndroidJUnitRunner (20-minute execution ceiling)"
  if timeout --signal=TERM --kill-after=10s 20m adb shell am instrument -w -r \
      app.lovable.privacygallery.test/androidx.test.runner.AndroidJUnitRunner \
      2>&1 | tee emulator-diagnostics/instrumentation.txt; then
    status_tests=0
  else
    status_tests=$?
    echo "FAIL: AndroidJUnitRunner command exited with status $status_tests"
    # Terminating the host adb client alone need not stop remote instrumentation.
    # Capture the failure before stopping only this disposable CI app.
    timeout 15s adb logcat -d -v time > emulator-diagnostics/instrumentation-failure-logcat.txt 2>&1 || true
    timeout 15s adb shell am force-stop app.lovable.privacygallery.test || true
    timeout 15s adb shell am force-stop app.lovable.privacygallery || true
  fi
  # AndroidJUnitRunner may report INSTRUMENTATION_CODE: -1 even
  # after JUnit test failures. Validate the REAL test verdict, not only
  # the process exit code or final instrumentation marker.
  if ! python3 scripts/check_android_instrumentation.py emulator-diagnostics/instrumentation.txt; then
    echo "FAIL: native instrumentation reported incomplete or failing tests"
    status_tests=1
  fi
  fi
else
  echo "FAIL: shared instrumentation APK could not be installed"
  status_tests=1
fi
# Preserve the crash buffer before the independent resize run can evict
# the native tombstone. Do not turn an instrumentation failure into PASS.
timeout 15s adb logcat -d -b crash -v time > emulator-diagnostics/instrumentation-crash-logcat.txt 2>&1 || true
# Native tests may relaunch or clear state; perform independent screenshot
# smoke against the EXACT same app binary, with no rebuilding.
adb install -r "$APP_APK"
adb shell pm path app.lovable.privacygallery | grep '^package:' >/dev/null
grant_smoke_media_permissions
bash scripts/emulator_navigation_smoke.sh || status_shell=$?
printf 'Instrumentation result=%s | UI launch/resize result=%s\n' "$status_tests" "$status_shell"
if (( status_tests != 0 || status_shell != 0 || status_cold != 0 )); then exit 1; fi
