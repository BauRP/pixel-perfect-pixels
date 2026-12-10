"""Verify actual packaged APK and base AAB manifests, not only source Gradle."""
import argparse
from pathlib import Path
import xml.etree.ElementTree as ET

ANDROID = "{http://schemas.android.com/apk/res/android}"
APP_ID = "app.lovable.privacygallery"
AD_APP_ID = "ca-app-pub-9902253594429663~9587409077"
AD_DEBUGGER = "com.google.android.gms.ads.flag.NATIVE_AD_DEBUGGER_ENABLED"


def verify_manifest(xml: str, expected_version: str, target_sdk: int = 37) -> None:
    if target_sdk not in (36, 37):
        raise ValueError("Unsupported release SDK contract")
    root = ET.fromstring(xml)
    apps = root.findall("application")
    sdks = root.findall("uses-sdk")
    if root.tag != "manifest" or len(apps) != 1 or len(sdks) != 1:
        raise ValueError("Missing or ambiguous packaged manifest structure")
    app, sdk = apps[0], sdks[0]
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
    permission_nodes = root.findall("uses-permission") + root.findall("uses-permission-sdk-23")
    permissions = {node.get(ANDROID + "name") for node in permission_nodes}
    if "android.permission.MANAGE_EXTERNAL_STORAGE" in permissions:
        raise ValueError("Release APK requests unrestricted file access")
    if "com.google.android.gms.permission.AD_ID" not in permissions:
        raise ValueError("Release APK lacks advertising permission")
    for name, max_sdk in (
        ("READ_MEDIA_IMAGES", None), ("READ_MEDIA_VIDEO", None),
        ("READ_MEDIA_VISUAL_USER_SELECTED", None),
        ("READ_EXTERNAL_STORAGE", "32"), ("WRITE_EXTERNAL_STORAGE", "29"),
    ):
        matching = [node for node in permission_nodes
                    if node.get(ANDROID + "name") == "android.permission." + name]
        if len(matching) != 1 or matching[0].get(ANDROID + "maxSdkVersion") != max_sdk:
            raise ValueError("Unexpected packaged media permission: " + name)
    if app.get(ANDROID + "resizeableActivity") != "true":
        raise ValueError("Release application must support resizable Android windows")
    activities = [node for node in app.findall("activity")
                  if node.get(ANDROID + "name") in (".MainActivity", APP_ID + ".MainActivity")]
    if len(activities) != 1 or activities[0].get(ANDROID + "resizeableActivity") != "true":
        raise ValueError("Release gallery Activity must be resizable")
    activity = activities[0]
    if activity.get(ANDROID + "exported") != "true":
        raise ValueError("Packaged gallery launcher is not exported")
    # MAIN and LAUNCHER must belong to the same intent filter. An isolated
    # MAIN or category on a different filter cannot launch the installed app.
    if not any(
        any(action.get(ANDROID + "name") == "android.intent.action.MAIN" for action in intent.findall("action"))
        and any(category.get(ANDROID + "name") == "android.intent.category.LAUNCHER" for category in intent.findall("category"))
        for intent in activity.findall("intent-filter")
    ):
        raise ValueError("Packaged gallery launcher filter missing")
    providers = [node for node in app.findall("provider")
                 if node.get(ANDROID + "authorities") == APP_ID + ".fileprovider"]
    if (len(providers) != 1 or providers[0].get(ANDROID + "exported") != "false"
            or providers[0].get(ANDROID + "grantUriPermissions") != "true"):
        raise ValueError("Release FileProvider must use explicit URI grants")
    provider = providers[0]
    if provider.get(ANDROID + "name") != "androidx.core.content.FileProvider":
        raise ValueError("Unexpected packaged media sharing provider")
    paths = [node for node in provider.findall("meta-data")
             if node.get(ANDROID + "name") == "android.support.FILE_PROVIDER_PATHS"]
    if len(paths) != 1 or not paths[0].get(ANDROID + "resource"):
        raise ValueError("Packaged media sharing paths missing")


def verify_manifest_pair(apk_xml: str, bundle_xml: str, expected_version: str, target_sdk: int = 37) -> None:
    # Both containers must independently meet the actual release contract.
    # Resource IDs can differ between binary APK XML and protobuf AAB XML.
    verify_manifest(apk_xml, expected_version, target_sdk)
    verify_manifest(bundle_xml, expected_version, target_sdk)
    def permission_contract(xml):
        root = ET.fromstring(xml)
        nodes = root.findall("uses-permission") + root.findall("uses-permission-sdk-23")
        return sorted((node.tag, node.get(ANDROID + "name", ""),
                       node.get(ANDROID + "maxSdkVersion", ""),
                       node.get(ANDROID + "usesPermissionFlags", "")) for node in nodes)
    if permission_contract(apk_xml) != permission_contract(bundle_xml):
        raise ValueError("APK/AAB packaged permission contracts differ")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("manifest", type=Path)
    parser.add_argument("version")
    parser.add_argument("--target-sdk", type=int, choices=(36, 37), default=37)
    parser.add_argument("--bundle-manifest", type=Path)
    args = parser.parse_args()
    apk_xml = args.manifest.read_text(encoding="utf-8")
    if args.bundle_manifest is not None:
        verify_manifest_pair(apk_xml, args.bundle_manifest.read_text(encoding="utf-8"),
                             args.version, args.target_sdk)
        print("Verified packaged release APK and AAB manifests")
    else:
        verify_manifest(apk_xml, args.version, args.target_sdk)
        print("Verified packaged release APK manifest")
