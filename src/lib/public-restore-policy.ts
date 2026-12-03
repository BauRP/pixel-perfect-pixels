/** Verify native Android public-media publication receipts before allowing
 * the encrypted Safe original to be removed from the index. A path inside
 * app-private Android/data or Android/obb is not a public restore receipt. */
export function isPublishedMediaDestination(path: unknown): path is string {
  if (typeof path !== "string" || !path || /[\x00-\x1f\x7f]/.test(path)) return false;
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
