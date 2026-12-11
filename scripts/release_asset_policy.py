"""Verify release upload receipts before an APK/AAB becomes downloadable."""
import hashlib
import json
from pathlib import Path
import sys
import os
import re
from urllib.parse import quote
def verify_uploaded_asset(receipt, name, size, sha256, *, require_digest=False):
    if (receipt.get("name") != name or receipt.get("state") != "uploaded"
            or receipt.get("size") != size):
        raise ValueError("Release asset upload is incomplete or mismatched")
    digest = receipt.get("digest")
    if require_digest and digest is None:
        raise ValueError("Signed release asset upload digest missing")
    if digest is not None and digest != "sha256:" + sha256:
        raise ValueError("Release asset upload digest mismatch")
    url = receipt.get("browser_download_url")
    if not isinstance(url, str) or not url.startswith("https://github.com/"):
        raise ValueError("Release asset lacks a valid download URL")
    return url


def verify_published_preview(release, repository, tag, source_sha, release_id, expected_assets):
    """Return only canonical URLs of the exact public preview, never draft URLs."""
    if (release.get("id") != release_id or release.get("tag_name") != tag
            or release.get("target_commitish") != source_sha
            or release.get("draft") is not False or release.get("prerelease") is not True):
        raise ValueError("Preview publication identity or visibility mismatch")
    assets = release.get("assets")
    if not isinstance(assets, list) or len(assets) != len(expected_assets):
        raise ValueError("Published preview asset coverage mismatch")
    by_name = {asset.get("name"): asset for asset in assets}
    if set(by_name) != set(expected_assets):
        raise ValueError("Published preview asset names mismatch")
    urls = {}
    for name, (size, digest) in expected_assets.items():
        url = verify_uploaded_asset(by_name[name], name, size, digest)
        expected = f"https://github.com/{repository}/releases/download/{quote(tag, safe='')}/{quote(name, safe='')}"
        if url != expected:
            raise ValueError("Published preview asset URL is not canonical: " + name)
        urls[name] = url
    return urls


def sha256_file(path):
    digest = hashlib.sha256()
    with path.open("rb") as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def verify_signed_provenance(lines, tag, source_sha, run_id=None, evidence=None):
    match = re.fullmatch(r"nova-gallery-signed-rc-([1-9][0-9]{0,8})-a([1-9][0-9]*)", tag)
    if not match or not re.fullmatch(r"[0-9a-f]{40}", source_sha):
        raise ValueError("Invalid signed candidate identity")
    required = {
        "source_sha": source_sha, "version_code": match.group(1),
        "run_attempt": match.group(2), "variant": "release",
        "min_sdk": "24", "target_sdk": "37",
    }
    for key, expected in required.items():
        if [line for line in lines if line.startswith(key + "=")] != [key + "=" + expected]:
            raise ValueError("Signed release provenance mismatch: " + key)
    run = [line for line in lines if line.startswith("run_id=")]
    if len(run) != 1 or not re.fullmatch(r"run_id=[1-9][0-9]*", run[0]) or (
            run_id is not None and run[0] != "run_id=" + run_id):
        raise ValueError("Signed release provenance run mismatch")
    signer = [line for line in lines if line.startswith("signing_cert_sha256=")]
    if len(signer) != 1 or not re.fullmatch(r"signing_cert_sha256=[0-9a-f]{64}", signer[0]):
        raise ValueError("Signed release provenance signer missing or invalid")
    if evidence is not None:
        # Compare the downloaded provenance with independently produced
        # signer, runtime and archive receipts, not just their syntax.
        fields = {
            "signing_cert_sha256": r"[0-9a-f]{64}",
            "full_matrix_run_id": r"[1-9][0-9]*",
            "full_matrix_run_attempt": r"[1-9][0-9]*",
            "sdk37_checkpoint_run_id": r"[1-9][0-9]*",
            "sdk37_checkpoint_run_attempt": r"[1-9][0-9]*",
            "offline_asset_count": r"[1-9][0-9]*",
            "offline_asset_manifest_sha256": r"[0-9a-f]{64}",
            "native_dex_count": r"[1-9][0-9]*",
            "native_dex_manifest_sha256": r"[0-9a-f]{64}",
            "previous_signed_candidate": r"(?:none|nova-gallery-signed-rc-[1-9][0-9]{0,8}-a[1-9][0-9]*)",
        }
        for key, pattern in fields.items():
            expected = [line for line in evidence if line.startswith(key + "=")]
            actual = [line for line in lines if line.startswith(key + "=")]
            if len(expected) != 1 or not re.fullmatch(key + "=" + pattern, expected[0]) or actual != expected:
                raise ValueError("Signed release provenance evidence mismatch: " + key)


def verify_signed_draft(pages, tag, source_sha, files, repository=None, run_id=None, evidence=None):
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
    expected_names = {"app-release.apk", "app-release.aab",
                      "nova-release-checksums.sha256", "nova-release-provenance.txt"}
    if set(by_name) != expected_names:
        raise ValueError("Unexpected signed release asset contract")
    local = {path.name: path for path in files}
    digests = {}
    for path in files:
        if path.stat().st_size <= 0:
            raise ValueError("Empty signed release asset")
        digest = sha256_file(path)
        digests[path.name] = digest
        # A signed release must have independent server-side byte evidence.
        # Name and length alone cannot prove the uploaded binary is identical.
        url = verify_uploaded_asset(by_name[path.name], path.name, path.stat().st_size, digest,
                                    require_digest=True)
        if repository is not None:
            expected = f"https://github.com/{repository}/releases/download/{quote(tag, safe='')}/{quote(path.name, safe='')}"
            if url != expected:
                raise ValueError("Signed release asset download belongs to another candidate")
    # The downloaded checksum file must be usable alongside the downloaded
    # binaries, not reference a CI runner's private directory structure.
    expected_checksums = "".join(f"{digests[name]}  {name}\n"
                                 for name in ("app-release.apk", "app-release.aab"))
    if local["nova-release-checksums.sha256"].read_text(encoding="ascii") != expected_checksums:
        raise ValueError("Signed release checksum file does not describe the exact assets")
    provenance = local["nova-release-provenance.txt"].read_text(encoding="utf-8").splitlines()
    verify_signed_provenance(provenance, tag, source_sha, run_id, evidence)
    return release["id"]


if __name__ == "__main__":
    if len(sys.argv) != 7:
        raise SystemExit("Expected tag, exact source SHA, APK, AAB, checksums and provenance")
    temp = Path(os.environ["RUNNER_TEMP"])
    evidence = []
    for name in ("nova-release-signer.txt", "nova-release-readiness.txt",
                 "nova-release-offline-payload.txt", "nova-release-continuity.txt"):
        evidence.extend((temp / name).read_text(encoding="utf-8").splitlines())
    print(verify_signed_draft(json.load(sys.stdin), sys.argv[1], sys.argv[2],
                              [Path(name) for name in sys.argv[3:]], os.environ["GITHUB_REPOSITORY"],
                              os.environ["GITHUB_RUN_ID"], evidence))
