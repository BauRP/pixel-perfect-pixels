"""Reject an already published or downgraded signed Nova Gallery version."""
import re
import sys

PREFIX = "refs/tags/nova-gallery-signed-rc-"
TAG = re.compile(r"refs/tags/nova-gallery-signed-rc-([1-9][0-9]{0,8})-a[1-9][0-9]*")
CODE = re.compile(r"[1-9][0-9]{0,8}")


def latest_signed_candidate(refs: str):
    highest = (0, 0, "")
    for line in refs.splitlines():
        if not line.strip():
            continue
        parts = line.split()
        if len(parts) != 2 or not re.fullmatch(r"[0-9a-f]{40}", parts[0]):
            raise ValueError("Malformed remote tag evidence")
        ref = parts[1]
        if not ref.startswith(PREFIX):
            continue
        match = TAG.fullmatch(ref)
        if not match:
            raise ValueError("Ambiguous signed release history")
        attempt = int(ref.rsplit("-a", 1)[1])
        highest = max(highest, (int(match.group(1)), attempt, ref.removeprefix("refs/tags/")))
    return highest


def verify_version(code: str, refs: str) -> int:
    if not CODE.fullmatch(code):
        raise ValueError("Invalid release versionCode")
    highest, _, _ = latest_signed_candidate(refs)
    if int(code) <= highest:
        raise ValueError("Release versionCode must exceed every published signed candidate")
    return highest


if __name__ == "__main__":
    if len(sys.argv) not in (2, 3) or (len(sys.argv) == 3 and sys.argv[2] != "--previous-tag"):
        raise SystemExit("Expected one candidate versionCode and optional --previous-tag")
    refs = sys.stdin.read()
    previous = verify_version(sys.argv[1], refs)
    if len(sys.argv) == 3:
        print(latest_signed_candidate(refs)[2])
    else:
        print(f"Verified release versionCode {sys.argv[1]} > previous signed tag {previous}")
