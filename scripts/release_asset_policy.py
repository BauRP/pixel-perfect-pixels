"""Verify release upload receipts before a preview becomes downloadable."""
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
