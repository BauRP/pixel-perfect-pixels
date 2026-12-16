import { hasAsciiControl } from "./ascii-control";

/** Accept only well-formed Android MediaStore metadata. A broken
 * provider row must never abort scanning every valid photograph. */
export type ValidNativeMedia = {
  uri: string;
  name: string;
  mime: string;
  relativePath: string;
  size: number;
  mtime: number;
};
// Native SecureVault returns only public external MediaStore rows. Never
// hand arbitrary content-provider addresses to Capacitor.convertFileSrc.
const PUBLIC_MEDIA_URI =
  /^content:\/\/media\/external(?:_[A-Za-z0-9_-]+)?\/(?:file|(?:images|video)\/media)\/[1-9][0-9]*$/;
/** encodeURIComponent throws for unpaired UTF-16 surrogates. Check only
 * strings containing surrogate code units; valid emoji remain unchanged. */
function wellFormedMediaText(value: string): boolean {
  if (!/[\uD800-\uDFFF]/.test(value)) return true;
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff) {
      const low = value.charCodeAt(++i);
      if (!(low >= 0xdc00 && low <= 0xdfff)) return false;
    } else if (code >= 0xdc00 && code <= 0xdfff) return false;
  }
  return true;
}
export function normalizeNativeMedia(raw: unknown): ValidNativeMedia | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const row = raw as Record<string, unknown>;
  if (
    typeof row.uri !== "string" ||
    !PUBLIC_MEDIA_URI.test(row.uri) ||
    hasAsciiControl(row.uri, true) ||
    typeof row.name !== "string" ||
    !row.name.trim() ||
    row.name.includes("/") ||
    !wellFormedMediaText(row.name)
  )
    return null;
  const relativePath = typeof row.relativePath === "string" ? row.relativePath : "";
  if (!wellFormedMediaText(relativePath)) return null;
  const mime = typeof row.mime === "string" ? row.mime.trim() : "";
  const type = mime.toLowerCase();
  // Typed MediaStore collections must agree with explicitly reported media
  // kinds. Generic or omitted MIME is handled by the existing extension
  // fallback, but a contradictory typed receipt is corrupt metadata.
  if (
    (row.uri.includes("/images/media/") && type.startsWith("video/")) ||
    (row.uri.includes("/video/media/") && type.startsWith("image/"))
  )
    return null;
  const finite = (n: unknown) =>
    typeof n === "number" && Number.isSafeInteger(n) && n >= 0 ? n : 0;
  return {
    uri: row.uri,
    name: row.name,
    mime,
    relativePath,
    size: finite(row.size),
    mtime: finite(row.mtime),
  };
}

/** Shared row identity for metadata only: never use this to rewrite an
 * Android deletion request or grant access to a different URI. */
export function publicMediaRowKey(uri: string): string | null {
  if (typeof uri !== "string" || !PUBLIC_MEDIA_URI.test(uri) || hasAsciiControl(uri, true))
    return null;
  return uri.replace(/\/(?:images|video)\/media\//, "/file/");
}

/** Native results are newest first. Keep one entry per actual provider row,
 * not per display name, so distinct files with the same name stay visible. */
export function createNativeMediaDeduplicator(): ((uri: string) => boolean) & {
  has(uri: string): boolean;
} {
  const seen = new Set<string>();
  const identity = (uri: string) => publicMediaRowKey(uri) ?? uri;
  const accept = (uri: string) => {
    // MediaStore.Files and typed image/video collections use the same
    // row ID within a volume. Suppress aliases without rewriting the
    // retained row URI or conflating separate storage volumes.
    const key = identity(uri);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  };
  return Object.assign(accept, { has: (uri: string) => seen.has(identity(uri)) });
}
