"""Choose an available, exact API27 image from the runner's SDK catalog."""
import sys
from pathlib import Path

PREFERENCE = (("google_apis", "x86_64"), ("google_apis", "x86"),
              ("default", "x86_64"), ("default", "x86"),
              ("google_apis_playstore", "x86_64"), ("google_apis_playstore", "x86"))


def select_image(catalog):
    # sdkmanager prints a pipe-delimited package table; never match a
    # description, substring, ARM package or different Android version.
    packages = {line.split("|", 1)[0].strip()
                for line in catalog.splitlines() if "|" in line}
    for target, arch in PREFERENCE:
        if f"system-images;android-27;{target};{arch}" in packages:
            return target, arch
    raise ValueError("No supported exact Android API27 x86 system image in SDK catalog")


if __name__ == "__main__":
    target, arch = select_image(Path(sys.argv[1]).read_text(encoding="utf-8"))
    print(f"target={target}\narch={arch}")
