"""Compare offline runtime assets in APK and AAB without extracting archives."""
import argparse
import hashlib
import json
from pathlib import Path
from zipfile import ZipFile


def runtime_assets(archive: Path, prefix: str):
    digests = {}
    config = None
    names = set()
    with ZipFile(archive) as bundle:
        for item in bundle.infolist():
            if item.filename in names:
                raise ValueError("Duplicate archive entry")
            names.add(item.filename)
            if item.is_dir() or not item.filename.startswith(prefix):
                continue
            name = item.filename[len(prefix):]
            if not name or any(part in ("", ".", "..") for part in name.split("/")) or "\\" in name:
                raise ValueError("Unsafe runtime asset path")
            if not (name.startswith("public/") or name in ("capacitor.config.json", "capacitor.plugins.json")):
                continue
            if name == "capacitor.config.json":
                if item.file_size > 1024 * 1024:
                    raise ValueError("Oversized Capacitor configuration")
                config = json.loads(bundle.read(item))
            digest = hashlib.sha256()
            with bundle.open(item) as stream:
                for block in iter(lambda: stream.read(65536), b""):
                    digest.update(block)
            digests[name] = (item.file_size, digest.hexdigest())
    for required in ("public/index.html", "capacitor.config.json", "capacitor.plugins.json"):
        if required not in digests or digests[required][0] == 0:
            raise ValueError("Missing or empty offline runtime asset: " + required)
    if not any(name.startswith("public/") and name.endswith(".js") and size > 0
               for name, (size, _) in digests.items()):
        raise ValueError("Missing bundled JavaScript")
    if not isinstance(config, dict) or config.get("appId") != "app.lovable.privacygallery":
        raise ValueError("Invalid packaged Capacitor identity")
    server = config.get("server", {})
    if not isinstance(server, dict) or server.get("url") or server.get("androidScheme") != "https":
        raise ValueError("Packaged app must use its offline HTTPS origin")
    plugins = config.get("plugins", {})
    bars = plugins.get("SystemBars") if isinstance(plugins, dict) else None
    if not isinstance(bars, dict) or bars.get("insetsHandling") != "disable":
        raise ValueError("Packaged app must retain its single native insets owner")
    return digests


def verify_payload(apk: Path, aab: Path):
    installed = runtime_assets(apk, "assets/")
    store = runtime_assets(aab, "base/assets/")
    if installed.keys() != store.keys():
        raise ValueError("APK/AAB offline asset sets differ")
    if installed != store:
        raise ValueError("APK/AAB offline asset bytes differ")
    # Deterministic manifest digest, not a substitute for signing or CI.
    manifest = json.dumps(installed, sort_keys=True, separators=(",", ":")).encode("utf-8")
    return len(installed), hashlib.sha256(manifest).hexdigest()


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("apk", type=Path)
    parser.add_argument("aab", type=Path)
    args = parser.parse_args()
    count, digest = verify_payload(args.apk, args.aab)
    print(f"offline_asset_count={count}\noffline_asset_manifest_sha256={digest}")
