#!/usr/bin/env python3
"""Reject and remove known sensitive Capacitor bridge payload lines before CI artifact upload.
No raw line is echoed; never claim a generic privacy audit is complete from this check alone.
"""
from pathlib import Path
import re
import sys

LOG_PREFIX = re.compile(r"(?:\b[VDIWEF]/Capacitor(?:/[A-Za-z]+)?\s*\(|\b[VDIWEF]\s+Capacitor(?:/[A-Za-z]+)?:)")
PAYLOAD = re.compile(r"(?:\bmethodData:\s*|\bactionArgs:\s*|Sending plugin error:\s*\{|JavaScript Error:\s*\{)")

def sanitize_text(text):
    lines = text.splitlines(keepends=True)
    count = 0
    result = []
    for line in lines:
        if LOG_PREFIX.search(line) and PAYLOAD.search(line):
            count += 1
            # Drop the whole line: metadata and filenames may be sensitive.
            result.append("[Nova privacy] blocked sensitive bridge payload\n")
        else:
            result.append(line)
    return "".join(result), count

def sanitize_directory(root):
    count = 0
    scanned = 0
    for path in sorted(Path(root).rglob("*.txt")):
        if "logcat" not in path.name and path.name not in ("boot-errors.txt",):
            continue
        text = path.read_text(encoding="utf-8", errors="replace")
        cleaned, leaks = sanitize_text(text)
        if leaks:
            path.write_text(cleaned, encoding="utf-8")
        count += leaks
        scanned += 1
    return scanned, count

if __name__ == "__main__":
    scanned, leaks = sanitize_directory(sys.argv[1] if len(sys.argv) > 1 else "emulator-diagnostics")
    print(f"Nova bridge privacy: {scanned} log files inspected; {leaks} sensitive lines blocked")
    if leaks:
        raise SystemExit(1)
