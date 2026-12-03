"""Verify the actual packaged release APK manifest, not only source Gradle."""
import argparse
from pathlib import Path
import xml.etree.ElementTree as ET

ANDROID = "{http://schemas.android.com/apk/res/android}"
APP_ID = "app.lovable.privacygallery"
AD_APP_ID = "ca-app-pub-9902253594429663~9587409077"
AD_DEBUGGER = "com.google.android.gms.ads.flag.NATIVE_AD_DEBUGGER_ENABLED"


def verify_manifest(xml: str, expected_version: str, target_sdk: int = 36) -> None:
    if target_sdk not in (36, 37):
        raise ValueError("Unsupported release SDK contract")
    root = ET.fromstring(xml)
    app = root.find("application")
    sdk = root.find("uses-sdk")
    if root.get("package") != APP_ID or root.get(ANDROID + "versionCode") != expected_version:
        raise ValueError("Packaged application identity or version mismatch")
    if sdk is None or sdk.get(ANDROID + "minSdkVersion") != "24" or sdk.get(ANDROID + "targetSdkVersion") != str(target_sdk):
        raise ValueError("Unexpected production SDK compatibility")
    if app is None or app.get(ANDROID + "debuggable", "false") != "false":
        raise ValueError("Release APK must be non-debuggable")
    if app.get(ANDROID + "allowBackup") != "false" or app.get(ANDROID + "usesCleartextTraffic") != "false":
        raise ValueError("Unexpected release privacy settings")
    meta = {}
    for item in app.findall("meta-data"):
        name = item.get(ANDROID + "name")
        if name in (AD_DEBUGGER, "com.google.android.gms.ads.APPLICATION_ID"):
            if name in meta:
                raise ValueError("Duplicate advertising metadata")
            meta[name] = item.get(ANDROID + "value")
    if meta.get(AD_DEBUGGER) != "false" or meta.get("com.google.android.gms.ads.APPLICATION_ID") != AD_APP_ID:
        raise ValueError("Unexpected packaged advertising metadata")
    permissions = {node.get(ANDROID + "name") for node in root.findall("uses-permission")}
    if "android.permission.MANAGE_EXTERNAL_STORAGE" in permissions:
        raise ValueError("Release APK requests unrestricted file access")
    if "com.google.android.gms.permission.AD_ID" not in permissions:
        raise ValueError("Release APK lacks advertising permission")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("manifest", type=Path)
    parser.add_argument("version")
    parser.add_argument("--target-sdk", type=int, choices=(36, 37), default=36)
    args = parser.parse_args()
    verify_manifest(args.manifest.read_text(encoding="utf-8"), args.version, args.target_sdk)
    print("Verified packaged release APK manifest")
