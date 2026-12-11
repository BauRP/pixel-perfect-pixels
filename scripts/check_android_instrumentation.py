#!/usr/bin/env python3
"""Reject AndroidJUnitRunner false positives (tested with real API24 logs).

Android instrumentation's exit marker can be -1 even when JUnit reported
Failures: 1. Keep a separate verdict from emulator screenshot/foreground
checks; NEVER turn a failing Java test suite into a successful API result.
"""
import re
import sys
from pathlib import Path


def instrumentation_passed(log: str) -> bool:
    if not re.search(r"(?m)^INSTRUMENTATION_CODE:\s*-1\s*$", log):
        return False
    # Every actual JUnit test reports a completed status=0. Zero executed
    # tests must not certify an emulator with a broken instrumentation setup.
    if not re.search(r"(?m)^INSTRUMENTATION_STATUS_CODE:\s*0\s*$", log):
        return False
    if re.search(r"(?m)^INSTRUMENTATION_STATUS_CODE:\s*-2\s*$", log):
        return False
    if re.search(r"(?m)^INSTRUMENTATION_FAILED", log):
        return False
    if re.search(r"(?m)^INSTRUMENTATION_RESULT:.*(?:shortMsg|error)", log, re.I):
        return False
    for result in re.finditer(
        r"Tests run:\s*(\d+)\s*,\s*Failures:\s*(\d+)", log
    ):
        if int(result.group(2)) > 0:
            return False
    return True


def completed_cases(log: str) -> set[tuple[str, str]]:
    """Strict coverage evidence from one discovery or real runner invocation.

    Discovery must itself enumerate the whole installed suite. In a real
    isolated run every discovered case must start and complete exactly once.
    """
    if not instrumentation_passed(log):
        raise ValueError("runner failed or incomplete")
    if re.findall(r"(?m)^INSTRUMENTATION_CODE:\s*(-?\d+)\s*$", log) != ["-1"]:
        raise ValueError("expected exactly one successful runner completion")
    fields = {}
    active = set()
    completed = set()
    totals = set()
    for line in log.splitlines():
        if line.startswith("INSTRUMENTATION_STATUS: "):
            key, sep, value = line[len("INSTRUMENTATION_STATUS: "):].partition("=")
            if sep and key in {"class", "test", "numtests"}:
                fields[key] = value.strip()
        elif line.startswith("INSTRUMENTATION_STATUS_CODE:"):
            code = line.split(":", 1)[1].strip()
            if code not in {"1", "0"}:
                raise ValueError("nonpassing runner status: " + code)
            try:
                case = (fields["class"], fields["test"])
                totals.add(int(fields["numtests"]))
            except (KeyError, ValueError) as exc:
                raise ValueError("missing runner case metadata") from exc
            if not re.fullmatch(r"[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)+", case[0]) or not case[1]:
                raise ValueError("invalid runner case identity")
            if code == "1":
                if case in active or case in completed:
                    raise ValueError("duplicate test start")
                active.add(case)
            else:
                if case not in active or case in completed:
                    raise ValueError("test completion without unique start")
                active.remove(case)
                completed.add(case)
            fields = {}
    if active or not completed or totals != {len(completed)}:
        raise ValueError("runner case count does not match completed tests")
    return completed


def verify_isolated(discovery: str, runs: list[str]) -> int:
    expected = completed_cases(discovery)
    actual = set()
    for run in runs:
        cases = completed_cases(run)
        if actual & cases:
            raise ValueError("duplicate case across isolated runs")
        actual.update(cases)
    if actual != expected:
        raise ValueError("isolated coverage differs from discovery")
    return len(actual)


def read_log(path: str) -> str:
    return Path(path).read_text(encoding="utf-8", errors="replace")


if __name__ == "__main__":
    if len(sys.argv) >= 3 and sys.argv[1] in {"--classes", "--verify-isolated"}:
        try:
            discovery = read_log(sys.argv[2])
            if sys.argv[1] == "--classes" and len(sys.argv) == 3:
                print("\n".join(sorted({case[0] for case in completed_cases(discovery)})))
            elif sys.argv[1] == "--verify-isolated" and len(sys.argv) >= 4:
                count = verify_isolated(discovery, [read_log(p) for p in sys.argv[3:]])
                print(f"AndroidJUnitRunner isolated coverage PASS: {count} unique tests")
            else:
                raise ValueError("invalid isolated runner arguments")
        except (OSError, ValueError) as exc:
            print("AndroidJUnitRunner isolated coverage FAIL: " + str(exc), file=sys.stderr)
            raise SystemExit(1)
        raise SystemExit(0)
    if len(sys.argv) != 2:
        raise SystemExit("usage: check_android_instrumentation.py PATH")
    passed = instrumentation_passed(Path(sys.argv[1]).read_text(
        encoding="utf-8", errors="replace"))
    print("AndroidJUnitRunner tests PASS" if passed else
          "AndroidJUnitRunner tests FAIL or incomplete")
    raise SystemExit(0 if passed else 1)
