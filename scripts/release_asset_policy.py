"""Verify release upload receipts before an APK/AAB becomes downloadable."""
import hashlib
import json
from pathlib import Path
import sys
def verify_uploaded_asset(receipt, name, size, sha256):
    if (receipt.get("name") != name or receipt.get("state") != "uploaded"
            or receipt.get("size") != size):
        raise ValueError("Release asset upload is incomplete or mismatched")
    digest = receipt.get("digest")
    if digest is not None and digest != "sha256:" + sha256:
        raise ValueError("Release asset upload digest mismatch")
    url = receipt.get("browser_download_url")
    if not isinstance(url, str) or not url.startswith("https://github.com/"):
        raise ValueError("Release asset lacks a valid download URL")
    return url


def verify_signed_draft(pages, tag, source_sha, files):
    candidates = [release for page in pages for release in page
                  if release.get("tag_name") == tag]
    if len(candidates) != 1:
        raise ValueError("Signed release draft missing or ambiguous")
    release = candidates[0]
    if (release.get("draft") is not True or release.get("prerelease") is not True
            or release.get("target_commitish") != source_sha
            or type(release.get("id")) is not int or release["id"] <= 0):
        raise ValueError("Signed release draft source or visibility mismatch")
    assets = release.get("assets")
    if not isinstance(assets, list) or len(assets) != len(files):
        raise ValueError("Signed release draft asset coverage mismatch")
    by_name = {asset.get("name"): asset for asset in assets}
    if set(by_name) != {path.name for path in files} or len(by_name) != len(files):
        raise ValueError("Signed release draft asset names mismatch")
    for path in files:
        digest = hashlib.sha256()
        with path.open("rb") as stream:
            for chunk in iter(lambda: stream.read(1024 * 1024), b""):
                digest.update(chunk)
        if path.stat().st_size <= 0:
            raise ValueError("Empty signed release asset")
        verify_uploaded_asset(by_name[path.name], path.name, path.stat().st_size, digest.hexdigest())
    return release["id"]


if __name__ == "__main__":
    if len(sys.argv) != 7:
        raise SystemExit("Expected tag, exact source SHA, APK, AAB, checksums and provenance")
    print(verify_signed_draft(json.load(sys.stdin), sys.argv[1], sys.argv[2],
                              [Path(name) for name in sys.argv[3:]]))
