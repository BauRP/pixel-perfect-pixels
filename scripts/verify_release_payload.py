"""Compare offline runtime assets in APK and AAB without extracting archives."""
import argparse
import hashlib
import json
import re
import struct
import zlib
from pathlib import Path
from html.parser import HTMLParser
from urllib.parse import urlsplit, unquote
from zipfile import ZipFile


class StartupAssets(HTMLParser):
    """Collect only executable entry scripts and startup styles/preloads."""
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.refs = []
        self.modules = 0
        self.scripts = []
        self.inline_boot = 0
        self.root_count = 0
        self.inline_body = ""
        self.in_inline_boot = False

    def handle_data(self, data):
        if self.in_inline_boot:
            self.inline_body += data

    def handle_endtag(self, tag):
        if tag == "script":
            self.in_inline_boot = False

    def handle_starttag(self, tag, attrs):
        if tag in ("script", "link") and len(dict(attrs)) != len(attrs):
            raise ValueError("Ambiguous startup resource attributes")
        attrs = dict(attrs)
        if tag == "base" and "href" in attrs:
            raise ValueError("Offline startup must not override its base URL")
        if attrs.get("id") == "root":
            if tag != "div":
                raise ValueError("Offline root must be a mountable div")
            self.root_count += 1
        if tag == "script":
            kind = (attrs.get("type") or "").lower()
            if "async" in attrs or "nomodule" in attrs or kind not in ("", "module", "text/javascript", "application/javascript"):
                raise ValueError("Offline startup script is not executable in its required order")
            if "src" in attrs:
                module = kind == "module"
                if not module and "defer" in attrs:
                    raise ValueError("Offline polyfill must execute before the module")
                self.modules += int(module)
                self.scripts.append((attrs["src"], module))
                self.refs.append((attrs["src"], "js" if module else None))
            else:
                if attrs.get("data-nova-boot-error") != "1" or kind == "module" or "defer" in attrs:
                    raise ValueError("Unexpected inline startup script")
                self.inline_boot += 1
                self.in_inline_boot = True
                self.scripts.append((None, False))
        elif tag == "link" and set((attrs.get("rel") or "").lower().split()) & {"stylesheet", "modulepreload"}:
            self.refs.append((attrs.get("href"), None))


def verify_startup_assets(html, digests):
    parser = StartupAssets()
    parser.feed(html.decode("utf-8"))
    parser.close()
    if (parser.modules != 1 or parser.inline_boot != 1 or parser.root_count != 1
            or parser.in_inline_boot or not parser.inline_body.strip()):
        raise ValueError("Missing or ambiguous offline startup contract")
    if (len(parser.scripts) != 3 or parser.scripts[0] != (None, False)
            or parser.scripts[1] != ("./assets/nova-core-polyfills.js", False)
            or not parser.scripts[2][1]):
        raise ValueError("Offline polyfills and module startup order mismatch")
    for url, extension in parser.refs:
        if not isinstance(url, str) or not url or url != url.strip():
            raise ValueError("Invalid offline startup asset reference")
        parsed = urlsplit(url)
        path = unquote(parsed.path)
        if parsed.scheme or parsed.netloc or url.startswith("//") or "\\" in path:
            raise ValueError("External offline startup asset")
        if path.startswith("./"):
            path = path[2:]
        elif path.startswith("/"):
            path = path[1:]
        if not path or any(p in ("", ".", "..") for p in path.split("/")):
            raise ValueError("Unsafe offline startup asset reference")
        if extension and not path.endswith("." + extension):
            raise ValueError("Invalid offline module entry extension")
        if digests.get("public/" + path, (0,))[0] <= 0:
            raise ValueError("Missing or empty referenced startup asset: " + path)


# These four official plugins are used by the shipped offline Android UI.
# The app's custom plugins are registered in MainActivity, not this JSON.
REQUIRED_NATIVE_PLUGINS = {
    ("@capacitor/app", "com.capacitorjs.plugins.app.AppPlugin"),
    ("@capacitor/filesystem", "com.capacitorjs.plugins.filesystem.FilesystemPlugin"),
    ("@capacitor/preferences", "com.capacitorjs.plugins.preferences.PreferencesPlugin"),
    ("@capacitor/status-bar", "com.capacitorjs.plugins.statusbar.StatusBarPlugin"),
}


def verify_native_plugin_registry(registry):
    if not isinstance(registry, list):
        raise ValueError("Invalid packaged native plugin registry")
    entries = set()
    classes = set()
    for item in registry:
        if not isinstance(item, dict):
            raise ValueError("Invalid packaged native plugin entry")
        package, classpath = item.get("pkg"), item.get("classpath")
        if (not isinstance(package, str) or not package.strip() or
                not isinstance(classpath, str) or not classpath.strip()):
            raise ValueError("Invalid packaged native plugin identity")
        if classpath in classes:
            raise ValueError("Duplicate packaged native plugin class")
        classes.add(classpath)
        entries.add((package, classpath))
    if not REQUIRED_NATIVE_PLUGINS.issubset(entries):
        raise ValueError("Missing required packaged native plugins")


def runtime_assets(archive: Path, prefix: str):
    digests = {}
    config = None
    registry = None
    html = None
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
            if name == "public/index.html":
                if item.file_size > 1024 * 1024:
                    raise ValueError("Oversized offline startup document")
                html = bundle.read(item)
            if name == "capacitor.config.json":
                if item.file_size > 1024 * 1024:
                    raise ValueError("Oversized Capacitor configuration")
                config = json.loads(bundle.read(item))
            if name == "capacitor.plugins.json":
                if item.file_size > 1024 * 1024:
                    raise ValueError("Oversized native plugin registry")
                registry = json.loads(bundle.read(item))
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
    verify_startup_assets(html, digests)
    verify_native_plugin_registry(registry)
    if not isinstance(config, dict) or config.get("appId") != "app.lovable.privacygallery":
        raise ValueError("Invalid packaged Capacitor identity")
    server = config.get("server", {})
    if (not isinstance(server, dict) or server.get("url") not in (None, "")
            or server.get("androidScheme") != "https"
            or server.get("hostname", "localhost") != "localhost"
            or server.get("cleartext", False) is not False
            or server.get("allowNavigation", []) != []):
        raise ValueError("Packaged app must use its exact offline HTTPS localhost origin")
    android = config.get("android", {})
    if not isinstance(android, dict) or android.get("allowMixedContent", False) is not False:
        raise ValueError("Packaged app must not enable mixed content")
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


def native_dex_manifest(archive: Path, bundle: bool):
    """Bind the actual executable base code, independent of ZIP metadata.

    AGP's APK and base AAB consume the same release dex output. Stream
    the original bytes; do not unpack archives or load entire dex files.
    """
    prefix = "base/dex/" if bundle else ""
    result = {}
    with ZipFile(archive) as package:
        for entry in package.infolist():
            name = entry.filename
            if not name.startswith(prefix):
                continue
            leaf = name[len(prefix):]
            if "/" in leaf or not leaf.startswith("classes") or not leaf.endswith(".dex"):
                continue
            if not re.fullmatch(r"classes(?:[2-9]|[1-9][0-9]+)?\.dex", leaf):
                raise ValueError("Unexpected native dex filename")
            if leaf in result or entry.is_dir() or entry.file_size < 112:
                raise ValueError("Missing or ambiguous native dex payload")
            digest = hashlib.sha256()
            signature = hashlib.sha1()
            with package.open(entry) as stream:
                header = stream.read(112)
                if (len(header) != 112 or not re.fullmatch(rb"dex\n0[0-9]{2}\x00", header[:8])
                        or struct.unpack_from("<I", header, 32)[0] != entry.file_size
                        or struct.unpack_from("<I", header, 36)[0] < 112
                        or struct.unpack_from("<I", header, 40)[0] != 0x12345678):
                    raise ValueError("Invalid native dex header")
                digest.update(header)
                signature.update(header[32:])
                checksum = zlib.adler32(header[12:])
                total = len(header)
                for block in iter(lambda: stream.read(65536), b""):
                    total += len(block)
                    digest.update(block)
                    signature.update(block)
                    checksum = zlib.adler32(block, checksum)
                if (total != entry.file_size or signature.digest() != header[12:32]
                        or checksum & 0xffffffff != struct.unpack_from("<I", header, 8)[0]):
                    raise ValueError("Invalid native dex checksum or signature")
            result[leaf] = (entry.file_size, digest.hexdigest())
    # Android discovers classes.dex, classes2.dex, ... as one sequence.
    expected = {"classes.dex"} | {f"classes{i}.dex" for i in range(2, len(result) + 1)}
    if result.keys() != expected:
        raise ValueError("Missing or noncontiguous native dex payload")
    return result


def verify_native_dex_pair(apk: Path, aab: Path):
    installed = native_dex_manifest(apk, False)
    store = native_dex_manifest(aab, True)
    if installed != store:
        raise ValueError("APK/AAB native dex bytes differ")
    manifest = json.dumps(installed, sort_keys=True, separators=(",", ":")).encode("utf-8")
    return len(installed), hashlib.sha256(manifest).hexdigest()


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("apk", type=Path)
    parser.add_argument("aab", type=Path)
    args = parser.parse_args()
    count, digest = verify_payload(args.apk, args.aab)
    dex_count, dex_digest = verify_native_dex_pair(args.apk, args.aab)
    print(f"offline_asset_count={count}\noffline_asset_manifest_sha256={digest}")
    print(f"native_dex_count={dex_count}\nnative_dex_manifest_sha256={dex_digest}")
