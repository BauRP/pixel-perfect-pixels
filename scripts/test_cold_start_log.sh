#!/usr/bin/env bash
set -euo pipefail
checker=scripts/check_cold_start_log.awk
marker=unique-cold-marker
pid=123
fixture="$(mktemp)"
trap 'rm -f "$fixture"' EXIT
printf '%s\n' '12-16 01:00:00.000 123 321 I Console: [NovaBoot] layout-js-ready' > "$fixture"
if awk -v pid="$pid" -v marker="$marker" -f "$checker" "$fixture"; then exit 1; fi
printf '%s\n' '12-16 01:00:01.000 999 999 I NovaColdStart: unique-cold-marker' >> "$fixture"
if awk -v pid="$pid" -v marker="$marker" -f "$checker" "$fixture"; then exit 1; fi
printf '%s\n' '12-16 01:00:02.000 124 321 I Console: [NovaBoot] layout-js-ready' >> "$fixture"
if awk -v pid="$pid" -v marker="$marker" -f "$checker" "$fixture"; then exit 1; fi
printf '%s\n' '12-16 01:00:03.000 123 321 I Console: [NovaBoot] layout-js-ready' >> "$fixture"
awk -v pid="$pid" -v marker="$marker" -f "$checker" "$fixture"
echo "Cold launch marker: four evidence cases PASS"
