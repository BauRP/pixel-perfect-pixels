import { hasAsciiControl } from "./ascii-control";

/** Verify native Android public-media publication receipts before allowing
 * the encrypted Safe original to be removed from the index. A path inside
 * app-private Android/data or Android/obb is not a public restore receipt. */
export function isPublishedMediaDestination(path: unknown): path is string {
  if (typeof path !== "string" || !path || hasAsciiControl(path)) return false;
  if (/^content:\/\/media\/external(?:_[A-Za-z0-9_-]+)?\/(?:images|video)\/media\/[1-9][0-9]*$/.test(path))
    return true;
  if (!/^\/(?:storage|sdcard|mnt\/sdcard)\//.test(path)) return false;
  if (path.endsWith("/") || path.includes("//") || path.includes("\\") ||
      path.split("/").some(part => part === "." || part === "..")) return false;
  const parts = path.split("/").slice(1);
  if (parts.some(part => !part.trim())) return false;
  // A native legacy writer always publishes inside a nonempty relative
  // directory under external storage, never the storage/volume root.
  // Keep OEM volume names and the documented sdcard aliases compatible.
  let rootLength: number;
  if (parts[0] === "storage") {
    rootLength = 2;
    if (parts[1] === "emulated") {
      if (!/^\d+$/.test(parts[2] ?? "")) return false;
      rootLength = 3;
    } else if (parts[1] === "self") {
      if (parts[2] !== "primary") return false;
      rootLength = 3;
    }
  } else rootLength = parts[0] === "mnt" ? 2 : 1;
  if (parts.length < rootLength + 2) return false;
  if (parts.some((part, index) => part.toLowerCase() === "android" &&
      ["data", "obb"].includes(parts[index + 1]?.toLowerCase() ?? ""))) return false;
  return true;
}


/** Recover the original album from existing Safe metadata, without
 * mistaking a relative album named "storage" or "sdcard" for a mount.
 * Unknown historical absolute paths/opaque provider URIs retain the
 * normal media-kind fallback. Reject unsafe known/relative directories.
 */
export function originalPublicRelativeDirectory(origPath: string | undefined, mime: string): string {
  const fallback = mime.toLowerCase().startsWith("video/") ? "Movies" : "Pictures";
  if (!origPath || origPath.startsWith("content:")) return fallback;
  const lastSlash = origPath.lastIndexOf("/");
  if (lastSlash < 0) return fallback;
  let relative = origPath.slice(0, lastSlash);
  if (origPath.startsWith("/")) {
    // Only a leading, complete Android mount prefix can be removed.
    // Check specialized roots first; /storage/self/primary is one root.
    const match = relative.match(/^\/(?:storage\/(?:emulated\/\d+|self\/primary|(?!emulated(?:\/|$)|self(?:\/|$))[^/]+)|mnt\/sdcard|sdcard)(?:\/(.*))?$/);
    if (!match) return fallback;
    relative = match[1] ?? "";
  }
  if (!relative) return fallback;
  if (relative.length > 512 || (/[\\:]/.test(relative) || hasAsciiControl(relative)) ||
      relative.split("/").some(part => !part.trim() || part === "." || part === ".."))
    throw new Error("Unsafe original media directory");
  const parts = relative.split("/");
  if (parts.some((part, i) => part.toLowerCase() === "android" &&
      ["data", "obb"].includes(parts[i+1]?.toLowerCase() ?? "")))
    throw new Error("Unsafe original media directory");
  return relative;
}
