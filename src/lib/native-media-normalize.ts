/** Accept only well-formed Android MediaStore metadata. A broken
 * provider row must never abort scanning every valid photograph. */
export type ValidNativeMedia = {
  uri: string; name: string; mime: string; relativePath: string;
  size: number; mtime: number;
};
// Native SecureVault returns only public external MediaStore rows. Never
// hand arbitrary content-provider addresses to Capacitor.convertFileSrc.
const PUBLIC_MEDIA_URI = /^content:\/\/media\/external(?:_[A-Za-z0-9_-]+)?\/(?:file|(?:images|video)\/media)\/[1-9][0-9]*$/;
export function normalizeNativeMedia(raw: unknown): ValidNativeMedia | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const row = raw as Record<string, unknown>;
  if (typeof row.uri !== "string" || !PUBLIC_MEDIA_URI.test(row.uri) || /[\x00-\x20\x7f]/.test(row.uri) ||
      typeof row.name !== "string" || !row.name.trim()) return null;
  const mime = typeof row.mime === "string" ? row.mime.trim() : "";
  const type = mime.toLowerCase();
  // Typed MediaStore collections must agree with explicitly reported media
  // kinds. Generic or omitted MIME is handled by the existing extension
  // fallback, but a contradictory typed receipt is corrupt metadata.
  if ((row.uri.includes("/images/media/") && type.startsWith("video/")) ||
      (row.uri.includes("/video/media/") && type.startsWith("image/"))) return null;
  const finite = (n: unknown) =>
    typeof n === "number" && Number.isSafeInteger(n) && n >= 0 ? n : 0;
  return {
    uri: row.uri, name: row.name,
    mime,
    relativePath: typeof row.relativePath === "string" ? row.relativePath : "",
    size: finite(row.size), mtime: finite(row.mtime),
  };
}

/** Native results are newest first. Keep one entry per actual provider row,
 * not per display name, so distinct files with the same name stay visible. */
export function createNativeMediaDeduplicator(): (uri: string) => boolean {
  const seen = new Set<string>();
  return (uri) => {
    if (seen.has(uri)) return false;
    seen.add(uri);
    return true;
  };
}
