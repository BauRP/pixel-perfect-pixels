import { publicMediaRowKey } from "./native-media-normalize";

/** Fast, exact matching of removed media from a successful Android
 * deletion or Safe import. A content URI is kept verbatim; only file://
 * paths have their scheme removed as in the original scanner.
 *
 * For old filesystem operations the returned path can be absolute while
 * the gallery stores a relative path. Precompute slash-boundary suffixes
 * once instead of rebuilding/scanning the full removal list for EVERY
 * displayed photo (quadratic work with large folders).
 */
export type RemovableMedia = { path: string; nativeUri?: string };

const normalizePath = (path: string): string => path.replace(/^file:\/\//, "");

export function createRemovalMatcher(paths: readonly string[]): (item: RemovableMedia) => boolean {
  const exact = new Set<string>();
  const publicRows = new Set<string>();
  const relativeSuffixes = new Set<string>();
  for (const original of paths) {
    const path = normalizePath(original);
    if (!path) continue;
    exact.add(path);
    const row = publicMediaRowKey(path);
    if (row) publicRows.add(row);
    // Content URIs are provider identities, never filesystem suffixes.
    if (path.startsWith("content://")) continue;
    // Old rule: a deleted absolute path ending in "/" + item.path also
    // matches. Materialize ONLY slash-boundary suffixes to keep it exact.
    for (let slash = path.indexOf("/"); slash !== -1; slash = path.indexOf("/", slash + 1)) {
      const suffix = path.slice(slash + 1);
      // A bare basename is not an identity: different albums can contain
      // the same filename. Legacy suffix matching requires a folder.
      if (suffix.includes("/")) relativeSuffixes.add(suffix);
    }
  }
  return (item) => {
    const identity = normalizePath(item.nativeUri ?? "");
    if (identity.startsWith("content://media/")) {
      // MediaStore rows on two volumes can have identical relative paths.
      // Only a receipt for this actual provider row may remove it.
      const row = publicMediaRowKey(identity);
      // Only UI cleanup after an already confirmed deletion: a rescan may
      // have switched the Files/typed URI alias of this same volume row.
      // Never rewrite the native deletion request or its exact receipt.
      return exact.has(identity) || (row !== null && publicRows.has(row));
    }
    return exact.has(identity) || exact.has(normalizePath(item.path)) ||
      relativeSuffixes.has(item.path);
  };
}
