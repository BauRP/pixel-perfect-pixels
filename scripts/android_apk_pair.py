#!/usr/bin/env python3
"""Bind a debug/instrumentation APK pair to its exact CI source and variant.

The producer checks the packaged SDK and actual matching signing certificates.
The consumer verifies the manifest and both byte hashes before installation.
This is a same-run provenance contract, not a cross-workflow trust mechanism.
"""
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys

APK_NAMES = ("app-debug.apk", "app-debug-androidTest.apk")
MANIFEST = "provenance.json"
HEX = re.compile(r"[0-9a-f]{64}")
SHA = re.compile(r"[0-9a-f]{40}")


def digest(path):
    h = hashlib.sha256()
    with path.open("rb") as source:
        for chunk in iter(lambda: source.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


def identity(sdk, env):
    if sdk not in (36, 37):
        raise ValueError("Unsupported SDK variant")
    source = env["GITHUB_SHA"]
    run = env["GITHUB_RUN_ID"]
    repo = env["GITHUB_REPOSITORY"]
    if not SHA.fullmatch(source) or not re.fullmatch(r"[1-9][0-9]*", run) or not repo:
        raise ValueError("Invalid CI identity")
    return {
        "schema": 1, "repository": repo, "source_sha": source,
        "run_id": run, "variant": "debug+debugAndroidTest",
        "min_sdk": 24, "compile_sdk": sdk, "target_sdk": sdk,
    }


def hashes(directory):
    result = {}
    for name in APK_NAMES:
        apk = directory / name
        if not apk.is_file() or apk.stat().st_size == 0:
            raise ValueError("Missing or empty APK: " + name)
        result[name] = digest(apk)
    return result


def signing_certificate(apk, tools):
    output = subprocess.check_output(
        [str(tools / "apksigner"), "verify", "--print-certs", str(apk)],
        text=True, stderr=subprocess.STDOUT,
    )
    certs = re.findall(r"(?m)^Signer #\d+ certificate SHA-256 digest: ([0-9a-fA-F]{64})$", output)
    if len(certs) != 1:
        raise ValueError("Expected one verified APK signing certificate")
    return certs[0].lower()


def inspect_pair(directory, sdk, tools):
    app = directory / APK_NAMES[0]
    badging = subprocess.check_output(
        [str(tools / "aapt2"), "dump", "badging", str(app)], text=True,
    )
    # Build-tools 37 changed sdkVersion to minSdkVersion. Accept either
    # exact spelling, but reject missing, duplicate or contradictory values.
    minimums = re.findall(r"(?m)^(?:minSdkVersion|sdkVersion):'([^'\r\n]+)'$", badging)
    targets = re.findall(r"(?m)^targetSdkVersion:'([^'\r\n]+)'$", badging)
    if minimums != ["24"] or targets != [str(sdk)]:
        raise ValueError("Packaged SDK mismatch: min=%r target=%r" % (minimums, targets))
    app_cert = signing_certificate(app, tools)
    test_cert = signing_certificate(directory / APK_NAMES[1], tools)
    if app_cert != test_cert:
        raise ValueError("Application and instrumentation signing identities differ")
    return app_cert


def write_manifest(directory, sdk, env, cert):
    if not isinstance(cert, str) or not HEX.fullmatch(cert):
        raise ValueError("Invalid signing certificate digest")
    data = {**identity(sdk, env), "signing_cert_sha256": cert,
            "apk_sha256": hashes(directory)}
    (directory / MANIFEST).write_text(
        json.dumps(data, sort_keys=True, indent=2) + "\n", encoding="utf-8")
    return data


def verify_manifest(directory, sdk, env):
    data = json.loads((directory / MANIFEST).read_text(encoding="utf-8"))
    expected = identity(sdk, env)
    if not isinstance(data, dict) or any(
            type(data.get(k)) is not type(v) or data[k] != v for k, v in expected.items()):
        raise ValueError("APK pair source, run or variant mismatch")
    if set(data) != set(expected) | {"signing_cert_sha256", "apk_sha256"}:
        raise ValueError("Unexpected provenance fields")
    cert = data["signing_cert_sha256"]
    if not isinstance(cert, str) or not HEX.fullmatch(cert):
        raise ValueError("Missing verified signing identity")
    if data["apk_sha256"] != hashes(directory):
        raise ValueError("APK pair byte hash mismatch")
    return data


def main():
    mode, folder, sdk_text, *extra = sys.argv[1:]
    directory, sdk = Path(folder), int(sdk_text)
    if mode == "write" and len(extra) == 1:
        # Ensure identity and both APK files are valid before inspecting.
        identity(sdk, os.environ)
        hashes(directory)
        data = write_manifest(directory, sdk, os.environ,
                              inspect_pair(directory, sdk, Path(extra[0])))
    elif mode == "verify" and not extra:
        data = verify_manifest(directory, sdk, os.environ)
    else:
        raise ValueError("Expected write DIR SDK BUILD_TOOLS or verify DIR SDK")
    print("Verified APK provenance:", data["source_sha"], data["run_id"],
          data["variant"], data["target_sdk"])


if __name__ == "__main__":
    main()
